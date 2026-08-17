const states = new Map();

function context(request) {
  const value = request.context && request.context.state && request.context.state.capabilityContext;
  if (!value || !value.windowHandle) throw new Error("Document Import requires an active utility window.");
  return value;
}

async function capability(request, operation, parameters, directAction) {
  const value = context(request);
  return markdownql.capabilities.request({
    windowHandle: value.windowHandle,
    windowGeneration: value.windowGeneration,
    workspaceGeneration: value.workspaceGeneration,
    documentGeneration: value.documentGeneration,
    capabilityID: "document.import",
    operation,
    parameters: parameters || {},
    userActionToken: directAction ? value.userActionToken : undefined
  });
}

function local(request) {
  const key = request.context.identity.contributionID;
  if (!states.has(key)) states.set(key, {
    catalog: [], providerStatus: null, sources: [], destination: null,
    allowAudio: "no", job: null, status: null
  });
  return states.get(key);
}

function tree(state) {
  const children = [
    { id: "import-heading", type: "label", text: "Import Documents", systemImage: "square.and.arrow.down" },
    { id: "import-formats", type: "text", text: `${state.catalog.length} format groups available` },
    { id: "import-engine", type: "text", text: `MarkItDown: ${state.providerStatus ? state.providerStatus.markItDown : "unknown"}` },
    { id: "import-add-source", type: "action-button", title: "Choose Sources…", actionID: "add-source", arguments: {} },
    { id: "import-source-count", type: "text", text: `${state.sources.length} source(s) selected` },
    { id: "import-destination", type: "action-button", title: state.destination ? "Change Destination…" : "Choose Destination…", actionID: "choose-destination", arguments: {} },
    { id: "import-audio", type: "picker", title: "Google audio transcription", selection: state.allowAudio, options: [
      { id: "no", title: "Do not allow" }, { id: "yes", title: "Allow for this batch" }
    ] }
  ];
  if (!state.job) children.push({ id: "import-start", type: "action-button", title: "Start Import", actionID: "start", arguments: {} });
  else {
    children.push({ id: "import-refresh", type: "action-button", title: "Refresh Status", actionID: "status", arguments: {} });
    children.push({ id: "import-cancel", type: "action-button", title: "Cancel", actionID: "cancel", arguments: {} });
  }
  if (state.status) {
    children.push({ id: "import-state", type: "text", text: `Status: ${state.status.state}` });
    for (const result of state.status.results || []) children.push({
      id: `import-result-${result.handle.rawValue}`, type: "action-button",
      title: `Open ${result.fileName}`, actionID: "open-result", arguments: { handle: result.handle }
    });
  }
  return { id: "import-root", type: "column", children };
}

async function render(request) {
  const state = local(request);
  state.catalog = (await capability(request, "catalog", {}, false)).formats || [];
  state.providerStatus = await capability(request, "provider-status", {}, false);
  return tree(state);
}

async function handleEvent(request) {
  const state = local(request);
  const selected = request.event && request.event.selectionChanged;
  if (selected && request.nodeID === "import-audio") state.allowAudio = selected.value;
  const action = request.event && request.event.action;
  if (action && action.actionID === "add-source") {
    const result = await capability(request, "add-source", {}, true);
    state.sources = [...state.sources, ...(result.sources || [])];
  }
  if (action && action.actionID === "choose-destination") {
    state.destination = (await capability(request, "choose-destination", {}, true)).destination;
  }
  if (action && action.actionID === "start" && state.sources.length && state.destination) {
    state.job = (await capability(request, "start", {
      sources: state.sources, destination: state.destination,
      allowGoogleAudioTranscription: state.allowAudio === "yes"
    }, true)).job;
    state.status = { state: "running" };
  }
  if (action && action.actionID === "status" && state.job) {
    state.status = await capability(request, "status", { handle: state.job }, false);
  }
  if (action && action.actionID === "cancel" && state.job) {
    await capability(request, "cancel", { handle: state.job }, true);
    state.status = { state: "cancelled" }; state.job = null;
  }
  if (action && action.actionID === "open-result") {
    await capability(request, "open-result", action.arguments, true);
  }
  return { root: tree(state) };
}

markdownql.registerCommand("open-importer", () => ({ requested: true }));
markdownql.registerSurface("import-window", render, handleEvent);

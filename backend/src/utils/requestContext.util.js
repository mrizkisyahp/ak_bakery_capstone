const { AsyncLocalStorage } = require('node:async_hooks');

const requestContextStorage = new AsyncLocalStorage();
const MAX_OPERATION_IDS_PER_REQUEST = 20;

function createRequestContext({ requestId = null } = {}) {
    return {
        requestId: typeof requestId === 'string' && requestId.trim() ? requestId.trim() : null,
        operationIds: [],
    };
}

function runWithRequestContext(contextOrOpts = {}, fn) {
    const store =
        contextOrOpts && Array.isArray(contextOrOpts.operationIds)
            ? contextOrOpts
            : createRequestContext(contextOrOpts);
    return requestContextStorage.run(store, fn);
}

function getRequestContext() {
    return requestContextStorage.getStore() || null;
}

function getRequestId() {
    const store = getRequestContext();
    return store ? store.requestId : null;
}

function recordRequestOperationId(operationId) {
    const store = getRequestContext();
    if (!store || typeof operationId !== 'string') {
        return;
    }
    const normalized = operationId.trim();
    if (!normalized) {
        return;
    }
    if (!store.operationIds.includes(normalized) && store.operationIds.length < MAX_OPERATION_IDS_PER_REQUEST) {
        store.operationIds.push(normalized);
    }
}

function getRequestOperationIds() {
    const store = getRequestContext();
    return store ? [...store.operationIds] : [];
}

module.exports = {
    createRequestContext,
    runWithRequestContext,
    getRequestContext,
    getRequestId,
    recordRequestOperationId,
    getRequestOperationIds,
};

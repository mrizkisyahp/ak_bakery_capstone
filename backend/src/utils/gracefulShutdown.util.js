const { extractSafeErrorCode } = require('./logger.util');

function formatShutdownError(err) {
    const name = err?.name || 'Error';
    const safeCode = extractSafeErrorCode(err);
    return safeCode ? `${name}/${safeCode}` : name;
}

function createGracefulShutdown({
    server,
    onShutdownStart,
    flushPendingTasks,
    closeRateLimitStore,
    closeDatabase,
    timeoutMs = 10000,
    logger = console,
    exit = process.exit,
} = {}) {
    let activePromise = null;
    let requestedExitCode = 0;

    return function shutdown({ signal = 'SIGTERM', exitCode = 0 } = {}) {
        requestedExitCode = Math.max(requestedExitCode, exitCode);
        if (activePromise) {
            return activePromise;
        }

        activePromise = (async () => {
            let hadError = false;
            const forceTimer = setTimeout(() => {
                logger.error?.(`[SHUTDOWN] Timeout (${timeoutMs}ms) setelah ${signal}; memaksa proses berhenti.`);
                exit(1);
            }, timeoutMs);
            forceTimer.unref?.();

            try {
                if (typeof onShutdownStart === 'function') {
                    try {
                        onShutdownStart({ signal, exitCode: requestedExitCode });
                    } catch (err) {
                        hadError = true;
                        logger.error?.('[SHUTDOWN] Gagal menandai status draining:', formatShutdownError(err));
                    }
                }

                if (server && typeof server.close === 'function') {
                    const isListening = server.listening !== false;
                    if (isListening) {
                        try {
                            await new Promise((resolve, reject) => {
                                server.close((err) => (err ? reject(err) : resolve()));
                                server.closeIdleConnections?.();
                            });
                        } catch (err) {
                            hadError = true;
                            logger.error?.('[SHUTDOWN] Gagal menutup HTTP server:', formatShutdownError(err));
                        }
                    }
                }

                if (typeof flushPendingTasks === 'function') {
                    try {
                        await flushPendingTasks();
                    } catch (err) {
                        hadError = true;
                        logger.error?.('[SHUTDOWN] Gagal menyelesaikan task tertunda:', formatShutdownError(err));
                    }
                }

                if (typeof closeRateLimitStore === 'function') {
                    try {
                        await closeRateLimitStore();
                    } catch (err) {
                        hadError = true;
                        logger.error?.('[SHUTDOWN] Gagal menutup store rate limiter:', formatShutdownError(err));
                    }
                }

                if (typeof closeDatabase === 'function') {
                    try {
                        await closeDatabase();
                    } catch (err) {
                        hadError = true;
                        logger.error?.('[SHUTDOWN] Gagal menutup pool database:', formatShutdownError(err));
                    }
                }
            } finally {
                clearTimeout(forceTimer);
            }

            exit(hadError ? 1 : requestedExitCode);
        })();

        return activePromise;
    };
}

module.exports = {
    createGracefulShutdown,
};

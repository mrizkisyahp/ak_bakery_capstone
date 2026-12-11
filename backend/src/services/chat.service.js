const defaultDb = require('../config/db');
const { loadAiConfig } = require('../config/ai.config');
const AppError = require('../utils/appError');
const defaultTokenUtil = require('../utils/token.util');
const { verifyActorInTx } = require('../utils/actorTx.util');
const { getWibDayStart, getNextWibMidnight } = require('../utils/wibDate.util');
const {
    normalizeUuid,
    buildPaginationMeta,
    resolveWhitelistedSort,
} = require('../utils/query.util');

const VALID_RAW_TOKEN_REGEX = /^[0-9a-f]{64}$/;

const SESSION_SORT_COLUMNS = Object.freeze({
    last_activity_at: 's.last_activity_at',
    created_at: 's.created_at',
});

const REQUEST_SORT_COLUMNS = Object.freeze({
    created_at: 'cr.created_at',
    finished_at: 'cr.finished_at',
});

function formatChatSession(row) {
    if (!row) return null;
    const formatted = {
        id: row.id,
        last_activity_at: row.last_activity_at,
        expires_at: row.expires_at ?? null,
        created_at: row.created_at,
    };
    if (row.message_count !== undefined) {
        formatted.message_count = Number(row.message_count) || 0;
        formatted.user_message_count = Number(row.user_message_count) || 0;
        formatted.assistant_message_count = Number(row.assistant_message_count) || 0;
        formatted.failed_request_count = Number(row.failed_request_count) || 0;
        formatted.pending_request_count = Number(row.pending_request_count) || 0;
    }
    return formatted;
}

function formatChatRequest(row) {
    if (!row) return null;
    return {
        id: row.id,
        session_id: row.session_id,
        user_message_id: row.user_message_id,
        request_key: row.request_key,
        status: row.status,
        error_code: row.error_code ?? null,
        finished_at: row.finished_at ?? null,
        created_at: row.created_at,
    };
}

function formatPublicChatRequest(row) {
    if (!row) return null;
    return {
        id: row.id,
        session_id: row.session_id,
        user_message_id: row.user_message_id,
        request_key: row.request_key,
        status: row.status,
        finished_at: row.finished_at ?? null,
        created_at: row.created_at,
    };
}

function formatPublicChatMessage(row) {
    if (!row) return null;
    return {
        id: row.id,
        session_id: row.session_id,
        role: row.role,
        content: row.content,
        reply_to_id: row.reply_to_id ?? null,
        created_at: row.created_at,
    };
}

function formatChatMessage(row, requestRow = null) {
    if (!row) return null;
    const request = requestRow
        ? formatChatRequest(requestRow)
        : row.request_id
          ? {
                id: row.request_id,
                session_id: row.session_id,
                user_message_id: row.id,
                request_key: row.request_key,
                status: row.request_status,
                error_code: row.request_error_code ?? null,
                finished_at: row.request_finished_at ?? null,
                created_at: row.request_created_at,
            }
          : null;

    return {
        id: row.id,
        session_id: row.session_id,
        role: row.role,
        content: row.content,
        reply_to_id: row.reply_to_id ?? null,
        model_name: row.model_name ?? null,
        intent: row.intent ?? null,
        created_at: row.created_at,
        request,
    };
}

function createChatService({
    db = defaultDb,
    aiChatClient,
    aiConfig = loadAiConfig(),
    tokenUtil = defaultTokenUtil,
} = {}) {
    if (!aiChatClient || typeof aiChatClient.sendMessage !== 'function') {
        throw new Error('aiChatClient dengan method sendMessage wajib disediakan.');
    }

    async function listPublicMessages({
        rawToken,
        page = 1,
        limit = 50,
        sortOrder = 'ASC',
    } = {}) {
        const emptyPagination = buildPaginationMeta({ page, limit, total: 0 });
        if (typeof rawToken !== 'string' || rawToken.length === 0) {
            return {
                hasCookie: false,
                cookieInvalid: false,
                session: null,
                messages: [],
                pagination: emptyPagination,
            };
        }

        if (!VALID_RAW_TOKEN_REGEX.test(rawToken)) {
            return {
                hasCookie: true,
                cookieInvalid: true,
                session: null,
                messages: [],
                pagination: emptyPagination,
            };
        }

        const tokenHash = tokenUtil.hashToken(rawToken);
        const { rows: sessionRows } = await db.query(
            `SELECT id, last_activity_at, expires_at, created_at
             FROM public.chat_sessions
             WHERE token_hash = $1
               AND (expires_at IS NULL OR expires_at > now())`,
            [tokenHash]
        );
        const session = sessionRows[0];

        if (!session) {
            return {
                hasCookie: true,
                cookieInvalid: true,
                session: null,
                messages: [],
                pagination: emptyPagination,
            };
        }

        const { rows: countRows } = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.chat_messages
             WHERE session_id = $1`,
            [session.id]
        );
        const total = countRows[0]?.total || 0;
        const offset = (page - 1) * limit;
        const dir = String(sortOrder).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

        const { rows: messageRows } = await db.query(
            `SELECT m.id,
                    m.session_id,
                    m.role,
                    m.content,
                    m.reply_to_id,
                    m.created_at
             FROM public.chat_messages m
             WHERE m.session_id = $1
             ORDER BY m.created_at ${dir}, m.id ${dir}
             LIMIT $2 OFFSET $3`,
            [session.id, limit, offset]
        );

        return {
            hasCookie: true,
            cookieInvalid: false,
            session: formatChatSession(session),
            messages: messageRows.map((row) => formatPublicChatMessage(row)),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function sendPublicMessage({ rawToken, message, requestKey }) {
        let client = null;
        let inTransaction = false;
        let rollbackError;
        let session;
        let activeRawToken = null;
        let userMsg;
        let pendingReq;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            let isNewSession = false;

            if (typeof rawToken === 'string' && VALID_RAW_TOKEN_REGEX.test(rawToken)) {
                const candidateHash = tokenUtil.hashToken(rawToken);
                const { rows: refreshedRows } = await client.query(
                    `UPDATE public.chat_sessions
                     SET last_activity_at = statement_timestamp(),
                         expires_at = statement_timestamp() + ($2::bigint * interval '1 millisecond')
                     WHERE token_hash = $1
                       AND (expires_at IS NULL OR expires_at > statement_timestamp())
                     RETURNING id, last_activity_at, expires_at, created_at`,
                    [candidateHash, aiConfig.chatSessionTtlMs]
                );
                if (refreshedRows[0]) {
                    session = refreshedRows[0];
                    activeRawToken = rawToken;
                }
            }

            if (!session) {
                isNewSession = true;
                activeRawToken = tokenUtil.generateToken();
                const newHash = tokenUtil.hashToken(activeRawToken);
                const { rows: createdSessionRows } = await client.query(
                    `INSERT INTO public.chat_sessions (token_hash, last_activity_at, expires_at)
                     VALUES ($1, statement_timestamp(), statement_timestamp() + ($2::bigint * interval '1 millisecond'))
                     RETURNING id, last_activity_at, expires_at, created_at`,
                    [newHash, aiConfig.chatSessionTtlMs]
                );
                session = createdSessionRows[0];
            }

            if (!isNewSession) {
                const { rows: existingReqRows } = await client.query(
                    `SELECT id,
                            session_id,
                            user_message_id,
                            request_key,
                            status,
                            error_code,
                            finished_at,
                            created_at,
                            (EXTRACT(EPOCH FROM (statement_timestamp() - created_at)) * 1000 >= $3) AS is_stale
                     FROM public.chat_requests
                     WHERE session_id = $1
                       AND request_key = $2
                     FOR UPDATE`,
                    [session.id, requestKey, aiConfig.chatStalePendingMs]
                );

                const existingReq = existingReqRows[0];
                if (existingReq) {
                    const { rows: existingMsgRows } = await client.query(
                        `SELECT id, session_id, role, content, reply_to_id, model_name, intent, created_at
                         FROM public.chat_messages
                         WHERE id = $1
                           AND session_id = $2`,
                        [existingReq.user_message_id, session.id]
                    );
                    const existingUserMsg = existingMsgRows[0];

                    if (!existingUserMsg) {
                        await client.query('ROLLBACK');
                        inTransaction = false;
                        throw new AppError('Konflik status permintaan chat.', 409);
                    }

                    if (existingUserMsg.content !== message) {
                        await client.query('ROLLBACK');
                        inTransaction = false;
                        throw new AppError('request_key sudah digunakan untuk pesan yang berbeda.', 409);
                    }

                    if (existingReq.status === 'SUCCEEDED') {
                        const { rows: assistantRows } = await client.query(
                            `SELECT id, session_id, role, content, reply_to_id, model_name, intent, created_at
                             FROM public.chat_messages
                             WHERE session_id = $1
                               AND reply_to_id = $2
                               AND role = 'ASSISTANT'
                             ORDER BY created_at DESC, id DESC
                             LIMIT 1`,
                            [session.id, existingUserMsg.id]
                        );
                        await client.query('COMMIT');
                        inTransaction = false;

                        return {
                            ok: true,
                            httpStatus: 200,
                            idempotentReplay: true,
                            setCookieToken: activeRawToken,
                            session: formatChatSession(session),
                            request: formatPublicChatRequest(existingReq),
                            userMessage: formatPublicChatMessage(existingUserMsg),
                            assistantMessage: assistantRows[0]
                                ? formatPublicChatMessage(assistantRows[0])
                                : null,
                        };
                    }

                    if (existingReq.status === 'PENDING') {
                        if (!existingReq.is_stale) {
                            await client.query('ROLLBACK');
                            inTransaction = false;
                            throw new AppError(
                                'Permintaan chat dengan request_key ini sedang diproses.',
                                409
                            );
                        }

                        const { rows: staleUpdatedRows } = await client.query(
                            `UPDATE public.chat_requests
                             SET status = 'FAILED'::public.request_status,
                                 error_code = 'AI_REQUEST_STALE_TIMEOUT',
                                 finished_at = statement_timestamp()
                             WHERE id = $1
                               AND status = 'PENDING'
                             RETURNING id, session_id, user_message_id, request_key, status, error_code, finished_at, created_at`,
                            [existingReq.id]
                        );
                        const staleReq = staleUpdatedRows[0] || existingReq;
                        await client.query('COMMIT');
                        inTransaction = false;

                        return {
                            ok: false,
                            httpStatus: 504,
                            publicMessage:
                                'Permintaan chat sebelumnya melewati batas waktu pemrosesan. Silakan kirim ulang dengan request_key baru.',
                            idempotentReplay: false,
                            setCookieToken: activeRawToken,
                            session: formatChatSession(session),
                            request: formatPublicChatRequest(staleReq),
                            userMessage: formatPublicChatMessage(existingUserMsg),
                            assistantMessage: null,
                        };
                    }

                    await client.query('ROLLBACK');
                    inTransaction = false;
                    throw new AppError(
                        'Permintaan chat sebelumnya dengan request_key ini gagal diproses. Gunakan request_key baru.',
                        409
                    );
                }
            }

            const { rows: insertedMsgRows } = await client.query(
                `INSERT INTO public.chat_messages (session_id, role, content)
                 VALUES ($1, 'USER'::public.chat_role, $2)
                 RETURNING id, session_id, role, content, reply_to_id, model_name, intent, created_at`,
                [session.id, message]
            );
            userMsg = insertedMsgRows[0];

            const { rows: insertedReqRows } = await client.query(
                `INSERT INTO public.chat_requests (session_id, user_message_id, request_key, status)
                 VALUES ($1, $2, $3, 'PENDING'::public.request_status)
                 RETURNING id, session_id, user_message_id, request_key, status, error_code, finished_at, created_at`,
                [session.id, userMsg.id, requestKey]
            );
            pendingReq = insertedReqRows[0];

            await client.query('COMMIT');
            inTransaction = false;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            throw err;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }

        let aiResult;
        try {
            aiResult = await aiChatClient.sendMessage({ message });
        } catch {
            aiResult = {
                ok: false,
                errorCode: 'AI_UPSTREAM_ERROR',
                statusCode: null,
                publicStatus: 502,
                publicMessage:
                    'Layanan chatbot sedang mengalami gangguan. Silakan coba lagi nanti.',
            };
        }

        let tx2Client = null;
        let tx2InTransaction = false;
        let tx2RollbackError;

        try {
            tx2Client = await db.pool.connect();
            await tx2Client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            tx2InTransaction = true;

            const { rows: lockedSessionRows } = await tx2Client.query(
                `SELECT id, last_activity_at, expires_at, created_at
                 FROM public.chat_sessions
                 WHERE id = $1
                 FOR NO KEY UPDATE`,
                [session.id]
            );
            const lockedSession = lockedSessionRows[0];

            if (!lockedSession) {
                await tx2Client.query('ROLLBACK');
                tx2InTransaction = false;
                throw new AppError('Sesi percakapan tidak lagi tersedia.', 409);
            }

            const { rows: lockedReqRows } = await tx2Client.query(
                `SELECT id, session_id, user_message_id, request_key, status, error_code, finished_at, created_at
                 FROM public.chat_requests
                 WHERE id = $1
                   AND session_id = $2
                 FOR UPDATE`,
                [pendingReq.id, session.id]
            );
            const lockedReq = lockedReqRows[0];

            if (!lockedReq) {
                await tx2Client.query('ROLLBACK');
                tx2InTransaction = false;
                throw new AppError('Sesi percakapan tidak lagi tersedia.', 409);
            }

            if (lockedReq.status === 'SUCCEEDED') {
                const { rows: assistantRows } = await tx2Client.query(
                    `SELECT id, session_id, role, content, reply_to_id, model_name, intent, created_at
                     FROM public.chat_messages
                     WHERE session_id = $1
                       AND reply_to_id = $2
                       AND role = 'ASSISTANT'
                     ORDER BY created_at DESC, id DESC
                     LIMIT 1`,
                    [session.id, userMsg.id]
                );
                await tx2Client.query('ROLLBACK');
                tx2InTransaction = false;

                return {
                    ok: true,
                    httpStatus: 200,
                    idempotentReplay: true,
                    setCookieToken: activeRawToken,
                    session: formatChatSession(session),
                    request: formatPublicChatRequest(lockedReq),
                    userMessage: formatPublicChatMessage(userMsg),
                    assistantMessage: assistantRows[0]
                        ? formatPublicChatMessage(assistantRows[0])
                        : null,
                };
            }

            if (lockedReq.status === 'FAILED') {
                await tx2Client.query('ROLLBACK');
                tx2InTransaction = false;

                return {
                    ok: false,
                    httpStatus: 504,
                    publicMessage:
                        'Permintaan chat gagal diproses. Silakan kirim ulang dengan request_key baru.',
                    idempotentReplay: false,
                    setCookieToken: activeRawToken,
                    session: formatChatSession(session),
                    request: formatPublicChatRequest(lockedReq),
                    userMessage: formatPublicChatMessage(userMsg),
                    assistantMessage: null,
                };
            }

            if (aiResult && aiResult.ok) {
                const { rows: assistantRows } = await tx2Client.query(
                    `INSERT INTO public.chat_messages (session_id, role, content, reply_to_id, model_name, intent)
                     SELECT m.session_id, 'ASSISTANT'::public.chat_role, $3, m.id, $4, $5
                     FROM public.chat_messages m
                     WHERE m.id = $2
                       AND m.session_id = $1
                       AND m.role = 'USER'
                     RETURNING id, session_id, role, content, reply_to_id, model_name, intent, created_at`,
                    [
                        session.id,
                        userMsg.id,
                        aiResult.answer,
                        aiResult.modelName ?? null,
                        aiResult.intent ?? null,
                    ]
                );
                const assistantMsg = assistantRows[0];

                if (!assistantMsg) {
                    await tx2Client.query('ROLLBACK');
                    tx2InTransaction = false;
                    throw new AppError('Pesan pengguna tidak lagi tersedia.', 409);
                }

                const { rows: updatedReqRows } = await tx2Client.query(
                    `UPDATE public.chat_requests
                     SET status = 'SUCCEEDED'::public.request_status,
                         error_code = NULL,
                         finished_at = statement_timestamp()
                     WHERE id = $1
                       AND status = 'PENDING'
                     RETURNING id, session_id, user_message_id, request_key, status, error_code, finished_at, created_at`,
                    [lockedReq.id]
                );
                const updatedReq = updatedReqRows[0];

                const { rows: updatedSessionRows } = await tx2Client.query(
                    `UPDATE public.chat_sessions
                     SET last_activity_at = statement_timestamp(),
                         expires_at = statement_timestamp() + ($2::bigint * interval '1 millisecond')
                     WHERE id = $1
                     RETURNING id, last_activity_at, expires_at, created_at`,
                    [session.id, aiConfig.chatSessionTtlMs]
                );
                const updatedSession = updatedSessionRows[0] || session;

                await tx2Client.query('COMMIT');
                tx2InTransaction = false;

                return {
                    ok: true,
                    httpStatus: 201,
                    idempotentReplay: false,
                    setCookieToken: activeRawToken,
                    session: formatChatSession(updatedSession),
                    request: formatPublicChatRequest(updatedReq),
                    userMessage: formatPublicChatMessage(userMsg),
                    assistantMessage: formatPublicChatMessage(assistantMsg),
                };
            }

            const errorCode =
                aiResult && typeof aiResult.errorCode === 'string' && aiResult.errorCode.trim()
                    ? aiResult.errorCode.trim()
                    : 'AI_UPSTREAM_ERROR';

            const { rows: failedReqRows } = await tx2Client.query(
                `UPDATE public.chat_requests
                 SET status = 'FAILED'::public.request_status,
                     error_code = $2,
                     finished_at = statement_timestamp()
                 WHERE id = $1
                   AND status = 'PENDING'
                 RETURNING id, session_id, user_message_id, request_key, status, error_code, finished_at, created_at`,
                [lockedReq.id, errorCode]
            );
            const failedReq = failedReqRows[0];

            await tx2Client.query('COMMIT');
            tx2InTransaction = false;

            return {
                ok: false,
                httpStatus: aiResult?.publicStatus || 502,
                publicMessage:
                    aiResult?.publicMessage ||
                    'Layanan chatbot sedang mengalami gangguan. Silakan coba lagi nanti.',
                idempotentReplay: false,
                setCookieToken: activeRawToken,
                session: formatChatSession(session),
                request: formatPublicChatRequest(failedReq),
                userMessage: formatPublicChatMessage(userMsg),
                assistantMessage: null,
            };
        } catch (err) {
            if (tx2InTransaction && tx2Client) {
                await tx2Client.query('ROLLBACK').catch((rbErr) => {
                    tx2RollbackError = rbErr;
                });
                tx2InTransaction = false;
            }
            if (tx2Client) {
                tx2Client.release(tx2RollbackError);
                tx2Client = null;
            }
            await db
                .query(
                    `UPDATE public.chat_requests
                     SET status = 'FAILED'::public.request_status,
                         error_code = 'DB_FINALIZE_ERROR',
                         finished_at = statement_timestamp()
                     WHERE id = $1
                       AND status = 'PENDING'`,
                    [pendingReq.id]
                )
                .catch(() => {});
            throw err;
        } finally {
            if (tx2Client) {
                tx2Client.release(tx2RollbackError);
                tx2Client = null;
            }
        }
    }

    async function listChatSessions({
        page = 1,
        limit = 20,
        includeExpired = 'true',
        hasFailedRequest,
        createdFrom,
        createdTo,
        sortBy = 'last_activity_at',
        sortOrder = 'DESC',
    } = {}) {
        const conditions = [];
        const params = [];

        if (includeExpired === 'false' || includeExpired === false) {
            conditions.push(`(s.expires_at IS NULL OR s.expires_at > now())`);
        }

        if (hasFailedRequest === 'true' || hasFailedRequest === true) {
            conditions.push(
                `EXISTS (SELECT 1 FROM public.chat_requests crf WHERE crf.session_id = s.id AND crf.status = 'FAILED')`
            );
        } else if (hasFailedRequest === 'false' || hasFailedRequest === false) {
            conditions.push(
                `NOT EXISTS (SELECT 1 FROM public.chat_requests crf WHERE crf.session_id = s.id AND crf.status = 'FAILED')`
            );
        }

        if (createdFrom) {
            params.push(getWibDayStart(createdFrom));
            conditions.push(`s.created_at >= $${params.length}`);
        }

        if (createdTo) {
            params.push(getNextWibMidnight(createdTo));
            conditions.push(`s.created_at < $${params.length}`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: SESSION_SORT_COLUMNS,
            defaultSortBy: 'last_activity_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 's.id DESC',
        });

        const { rows: countRows } = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.chat_sessions s
             ${whereClause}`,
            params
        );
        const total = countRows[0]?.total || 0;
        const offset = (page - 1) * limit;

        const dataParams = [...params, limit, offset];
        const { rows } = await db.query(
            `SELECT s.id,
                    s.last_activity_at,
                    s.expires_at,
                    s.created_at,
                    COALESCE(msg_agg.message_count, 0)::int AS message_count,
                    COALESCE(msg_agg.user_message_count, 0)::int AS user_message_count,
                    COALESCE(msg_agg.assistant_message_count, 0)::int AS assistant_message_count,
                    COALESCE(req_agg.failed_request_count, 0)::int AS failed_request_count,
                    COALESCE(req_agg.pending_request_count, 0)::int AS pending_request_count
             FROM public.chat_sessions s
             LEFT JOIN LATERAL (
                 SELECT COUNT(*) AS message_count,
                        COUNT(*) FILTER (WHERE m.role = 'USER') AS user_message_count,
                        COUNT(*) FILTER (WHERE m.role = 'ASSISTANT') AS assistant_message_count
                 FROM public.chat_messages m
                 WHERE m.session_id = s.id
             ) msg_agg ON true
             LEFT JOIN LATERAL (
                 SELECT COUNT(*) FILTER (WHERE cr.status = 'FAILED') AS failed_request_count,
                        COUNT(*) FILTER (WHERE cr.status = 'PENDING') AS pending_request_count
                 FROM public.chat_requests cr
                 WHERE cr.session_id = s.id
             ) req_agg ON true
             ${whereClause}
             ORDER BY ${orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        return {
            sessions: rows.map((row) => formatChatSession(row)),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function getChatSessionById(sessionId) {
        const normalizedSessionId = normalizeUuid(sessionId);
        const { rows } = await db.query(
            `SELECT s.id,
                    s.last_activity_at,
                    s.expires_at,
                    s.created_at,
                    COALESCE(msg_agg.message_count, 0)::int AS message_count,
                    COALESCE(msg_agg.user_message_count, 0)::int AS user_message_count,
                    COALESCE(msg_agg.assistant_message_count, 0)::int AS assistant_message_count,
                    COALESCE(req_agg.failed_request_count, 0)::int AS failed_request_count,
                    COALESCE(req_agg.pending_request_count, 0)::int AS pending_request_count
             FROM public.chat_sessions s
             LEFT JOIN LATERAL (
                 SELECT COUNT(*) AS message_count,
                        COUNT(*) FILTER (WHERE m.role = 'USER') AS user_message_count,
                        COUNT(*) FILTER (WHERE m.role = 'ASSISTANT') AS assistant_message_count
                 FROM public.chat_messages m
                 WHERE m.session_id = s.id
             ) msg_agg ON true
             LEFT JOIN LATERAL (
                 SELECT COUNT(*) FILTER (WHERE cr.status = 'FAILED') AS failed_request_count,
                        COUNT(*) FILTER (WHERE cr.status = 'PENDING') AS pending_request_count
                 FROM public.chat_requests cr
                 WHERE cr.session_id = s.id
             ) req_agg ON true
             WHERE s.id = $1`,
            [normalizedSessionId]
        );
        const session = rows[0];
        if (!session) {
            throw new AppError('Sesi chat tidak ditemukan.', 404);
        }
        return formatChatSession(session);
    }

    async function listChatSessionMessages({
        sessionId,
        page = 1,
        limit = 50,
        role,
        sortOrder = 'ASC',
    } = {}) {
        const normalizedSessionId = normalizeUuid(sessionId);
        const session = await getChatSessionById(normalizedSessionId);

        const conditions = ['m.session_id = $1'];
        const params = [normalizedSessionId];
        if (role) {
            params.push(role);
            conditions.push(`m.role = $${params.length}::public.chat_role`);
        }

        const whereClause = `WHERE ${conditions.join(' AND ')}`;
        const { rows: countRows } = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.chat_messages m
             ${whereClause}`,
            params
        );
        const total = countRows[0]?.total || 0;
        const offset = (page - 1) * limit;
        const dir = String(sortOrder).toUpperCase() === 'DESC' ? 'DESC' : 'ASC';

        const dataParams = [...params, limit, offset];
        const { rows: messageRows } = await db.query(
            `SELECT m.id,
                    m.session_id,
                    m.role,
                    m.content,
                    m.reply_to_id,
                    m.model_name,
                    m.intent,
                    m.created_at,
                    cr.id AS request_id,
                    cr.request_key,
                    cr.status AS request_status,
                    cr.error_code AS request_error_code,
                    cr.finished_at AS request_finished_at,
                    cr.created_at AS request_created_at
             FROM public.chat_messages m
             LEFT JOIN public.chat_requests cr
               ON cr.user_message_id = m.id
              AND cr.session_id = m.session_id
             ${whereClause}
             ORDER BY m.created_at ${dir}, m.id ${dir}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        return {
            session,
            messages: messageRows.map((row) => formatChatMessage(row)),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function listChatRequests({
        page = 1,
        limit = 20,
        sessionId,
        status,
        errorCode,
        createdFrom,
        createdTo,
        sortBy = 'created_at',
        sortOrder = 'DESC',
    } = {}) {
        const conditions = [];
        const params = [];

        if (sessionId) {
            params.push(normalizeUuid(sessionId));
            conditions.push(`cr.session_id = $${params.length}`);
        }
        if (status) {
            params.push(status);
            conditions.push(`cr.status = $${params.length}::public.request_status`);
        }
        if (errorCode) {
            params.push(errorCode);
            conditions.push(`cr.error_code = $${params.length}`);
        }
        if (createdFrom) {
            params.push(getWibDayStart(createdFrom));
            conditions.push(`cr.created_at >= $${params.length}`);
        }
        if (createdTo) {
            params.push(getNextWibMidnight(createdTo));
            conditions.push(`cr.created_at < $${params.length}`);
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const { orderClause } = resolveWhitelistedSort({
            sortBy,
            sortOrder,
            allowedColumns: REQUEST_SORT_COLUMNS,
            defaultSortBy: 'created_at',
            defaultSortOrder: 'DESC',
            tieBreakerSql: 'cr.id DESC',
        });

        const { rows: countRows } = await db.query(
            `SELECT COUNT(*)::int AS total
             FROM public.chat_requests cr
             ${whereClause}`,
            params
        );
        const total = countRows[0]?.total || 0;
        const offset = (page - 1) * limit;

        const dataParams = [...params, limit, offset];
        const { rows } = await db.query(
            `SELECT cr.id,
                    cr.session_id,
                    cr.user_message_id,
                    cr.request_key,
                    cr.status,
                    cr.error_code,
                    cr.finished_at,
                    cr.created_at
             FROM public.chat_requests cr
             ${whereClause}
             ORDER BY ${orderClause}
             LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
            dataParams
        );

        return {
            requests: rows.map((row) => formatChatRequest(row)),
            pagination: buildPaginationMeta({ page, limit, total }),
        };
    }

    async function runRetentionCleanupInternal(client) {
        const BATCH_SIZE = 5000;
        const { rows: cutoffRows } = await client.query(
            `SELECT (transaction_timestamp() - ($1::int * interval '1 day')) AS cutoff_at`,
            [aiConfig.chatRetentionDays]
        );
        const cutoffAt = cutoffRows[0]?.cutoff_at ?? null;

        let deletedMessagesCount = 0;
        while (true) {
            const batchResult = await client.query(
                `WITH batch AS (
                    SELECT id
                    FROM public.chat_messages
                    WHERE created_at < (transaction_timestamp() - ($1::int * interval '1 day'))
                    ORDER BY created_at ASC, id ASC
                    LIMIT $2
                 )
                 DELETE FROM public.chat_messages m
                 USING batch b
                 WHERE m.id = b.id`,
                [aiConfig.chatRetentionDays, BATCH_SIZE]
            );
            const count = batchResult.rowCount || 0;
            deletedMessagesCount += count;
            if (count < BATCH_SIZE) {
                break;
            }
        }

        let deletedSessionsCount = 0;
        while (true) {
            const { rows: candidateRows } = await client.query(
                `SELECT s.id
                 FROM public.chat_sessions s
                 WHERE NOT EXISTS (
                     SELECT 1
                     FROM public.chat_messages m
                     WHERE m.session_id = s.id
                 )
                 ORDER BY s.id ASC
                 LIMIT $1
                 FOR UPDATE OF s SKIP LOCKED`,
                [BATCH_SIZE]
            );
            const candidateIds = candidateRows.map((row) => row.id);
            if (candidateIds.length === 0) {
                break;
            }

            const deletedSessionsResult = await client.query(
                `DELETE FROM public.chat_sessions s
                 WHERE s.id = ANY($1::uuid[])
                   AND NOT EXISTS (
                       SELECT 1
                       FROM public.chat_messages m
                       WHERE m.session_id = s.id
                   )`,
                [candidateIds]
            );
            const deletedCount = deletedSessionsResult.rowCount || 0;
            deletedSessionsCount += deletedCount;
            if (candidateIds.length < BATCH_SIZE || deletedCount === 0) {
                break;
            }
        }

        return {
            retention_days: aiConfig.chatRetentionDays,
            cutoff_at: cutoffAt,
            deleted_messages_count: deletedMessagesCount,
            deleted_sessions_count: deletedSessionsCount,
        };
    }

    async function runRetentionCleanup() {
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            const summary = await runRetentionCleanupInternal(client);

            await client.query('COMMIT');
            inTransaction = false;

            return summary;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            throw err;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    async function runRetentionCleanupAsOwner({ actorId, actorSessionId } = {}) {
        let client = null;
        let inTransaction = false;
        let rollbackError;

        try {
            client = await db.pool.connect();
            await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
            inTransaction = true;

            await verifyActorInTx(client, {
                actorId,
                actorSessionId,
                allowedRoles: ['SUPERADMIN'],
            });

            const summary = await runRetentionCleanupInternal(client);

            await client.query('COMMIT');
            inTransaction = false;

            return summary;
        } catch (err) {
            if (inTransaction && client) {
                await client.query('ROLLBACK').catch((rbErr) => {
                    rollbackError = rbErr;
                });
                inTransaction = false;
            }
            throw err;
        } finally {
            if (client) {
                client.release(rollbackError);
                client = null;
            }
        }
    }

    return {
        listPublicMessages,
        sendPublicMessage,
        listChatSessions,
        getChatSessionById,
        listChatSessionMessages,
        listChatRequests,
        runRetentionCleanup,
        runRetentionCleanupAsOwner,
    };
}

module.exports = {
    createChatService,
    formatChatSession,
    formatChatMessage,
    formatChatRequest,
    formatPublicChatMessage,
    formatPublicChatRequest,
};

import crypto from 'node:crypto';
export const REQUEST_ID_HEADER = 'x-request-id';
export function requestIdMiddleware(req, res, next) {
    const incoming = req.header(REQUEST_ID_HEADER);
    const requestId = incoming && incoming.trim().length > 0 && incoming.length <= 128
        ? incoming.trim()
        : crypto.randomUUID();
    res.locals.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    next();
}
//# sourceMappingURL=requestId.js.map
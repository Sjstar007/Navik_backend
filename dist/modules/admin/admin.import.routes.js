import { Router } from 'express';
import { validateRequest } from '../../middleware/validate.js';
import { buildCsvTemplate, commitSpreadsheetImport, previewSpreadsheetImport, } from './admin.import.service.js';
import { importPayloadSchema } from './admin.schema.js';
export const adminImportRouter = Router();
adminImportRouter.get('/import/template.csv', (_req, res) => {
    const csv = buildCsvTemplate();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="avsarpath-exam-import-template.csv"');
    res.status(200).send(csv);
});
adminImportRouter.post('/import/preview', validateRequest({ body: importPayloadSchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const result = await previewSpreadsheetImport(body);
        res.status(200).json({
            data: {
                summary: result.summary,
                truncated: result.truncated,
                rows: result.rows,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
adminImportRouter.post('/import/commit', validateRequest({ body: importPayloadSchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const result = await commitSpreadsheetImport({
            ...body,
            actorId: req.adminUser?.sub,
        });
        res.status(200).json({ data: result });
    }
    catch (err) {
        next(err);
    }
});
//# sourceMappingURL=admin.import.routes.js.map
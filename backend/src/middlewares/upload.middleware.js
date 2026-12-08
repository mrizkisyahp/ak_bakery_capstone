const multer = require('multer');
const AppError = require('../utils/appError');
const { MAX_IMAGE_BYTES } = require('../utils/image.util');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_IMAGE_BYTES,
        files: 1,
        fields: 5,
    },
});

function uploadSingleImage(req, res, next) {
    upload.single('image')(req, res, (err) => {
        if (!err) {
            if (!req.body || typeof req.body !== 'object') {
                req.body = {};
            }
            return next();
        }

        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return next(new AppError('Ukuran file gambar maksimal 2 MB.', 413));
            }
            if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
                return next(
                    new AppError('Hanya satu file gambar yang diizinkan pada field image.', 400)
                );
            }
            return next(new AppError('Gagal memproses upload gambar multipart.', 400));
        }

        return next(err);
    });
}

module.exports = {
    uploadSingleImage,
};

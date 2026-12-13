const {
    op,
    jsonBody,
    okRes,
    createdRes,
    qParam,
    pathUuidParam,
    enumParam,
    boolStringParam,
    stdListParams,
    uuidSchema,
    moneySchema,
    wibDateSchema,
    timestampSchema,
} = require('../components');

const mediaUploadBody = {
    required: true,
    content: {
        'multipart/form-data': {
            schema: {
                type: 'object',
                required: ['image'],
                properties: {
                    image: {
                        type: 'string',
                        format: 'binary',
                        description: 'File gambar JPEG/PNG/WebP maksimal 5 MB (validasi MIME + magic bytes).',
                    },
                    is_primary: { type: 'boolean' },
                    position: { type: 'integer', minimum: 0 },
                },
            },
        },
    },
};

const paths = {
    '/api/v1/product-categories': {
        get: op({
            operationId: 'listProductCategories',
            tags: ['Catalog'],
            summary: 'Daftar kategori produk (SUPERADMIN & ADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                boolStringParam('is_active', 'Filter status aktif kategori.'),
            ],
            responses: {
                200: okRes('Daftar kategori produk.', {
                    type: 'object',
                    properties: {
                        categories: {
                            type: 'array',
                            items: { $ref: '#/components/schemas/ProductCategory' },
                        },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createProductCategory',
            tags: ['Catalog'],
            summary: 'Buat kategori produk baru (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Kue Basah' },
                    is_active: { type: 'boolean', default: true },
                },
            }),
            errorCodes: [400, 401, 403, 409, 500],
            responses: {
                201: createdRes('Kategori produk berhasil dibuat.', {
                    type: 'object',
                    properties: { category: { $ref: '#/components/schemas/ProductCategory' } },
                }),
            },
        }),
    },
    '/api/v1/product-categories/{id}': {
        parameters: [pathUuidParam('id', 'UUID kategori produk.')],
        get: op({
            operationId: 'getProductCategoryById',
            tags: ['Catalog'],
            summary: 'Detail kategori produk (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail kategori produk.', {
                    type: 'object',
                    properties: { category: { $ref: '#/components/schemas/ProductCategory' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateProductCategory',
            tags: ['Catalog'],
            summary: 'Perbarui kategori produk (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string' },
                    is_active: { type: 'boolean' },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Kategori produk berhasil diperbarui.', {
                    type: 'object',
                    properties: { category: { $ref: '#/components/schemas/ProductCategory' } },
                }),
            },
        }),
        delete: op({
            operationId: 'deleteProductCategory',
            tags: ['Catalog'],
            summary: 'Hapus kategori produk jika belum direferensikan (SUPERADMIN)',
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Kategori produk berhasil dihapus.', {
                    type: 'object',
                    required: ['deleted_id'],
                    properties: { deleted_id: uuidSchema() },
                }),
            },
        }),
    },
    '/api/v1/products': {
        get: op({
            operationId: 'listProducts',
            tags: ['Catalog'],
            summary: 'Daftar produk (SUPERADMIN & ADMIN; field HPP disembunyikan dari ADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'retail_price', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                qParam('product_category_id', uuidSchema(), 'Filter kategori produk.'),
                boolStringParam('is_active', 'Filter status aktif produk.'),
                boolStringParam('can_sell_individually', 'Filter apakah dapat dijual satuan.'),
                boolStringParam('is_published', 'Filter status publikasi katalog publik.'),
            ],
            responses: {
                200: okRes('Daftar produk.', {
                    type: 'object',
                    properties: {
                        products: { type: 'array', items: { $ref: '#/components/schemas/Product' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createProduct',
            tags: ['Catalog'],
            summary: 'Buat master produk baru beserta histori harga awal (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['product_category_id', 'name', 'retail_price', 'hpp'],
                additionalProperties: false,
                properties: {
                    product_category_id: uuidSchema(),
                    product_code: {
                        type: 'string',
                        nullable: true,
                        maxLength: 32,
                        pattern: '^[A-Z0-9][A-Z0-9_-]{0,31}$',
                        example: 'P001',
                    },
                    name: { type: 'string', example: 'Roti Keju Manis' },
                    retail_price: moneySchema('12000.00'),
                    hpp: moneySchema('5500.00'),
                    is_active: { type: 'boolean', default: true },
                    can_sell_individually: { type: 'boolean', default: true },
                    is_published: { type: 'boolean', default: false },
                    description: { type: 'string', nullable: true },
                    composition: { type: 'string', nullable: true },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Produk berhasil dibuat.', {
                    type: 'object',
                    properties: { product: { $ref: '#/components/schemas/Product' } },
                }),
            },
        }),
    },
    '/api/v1/products/{id}': {
        parameters: [pathUuidParam('id', 'UUID produk.')],
        get: op({
            operationId: 'getProductById',
            tags: ['Catalog'],
            summary: 'Detail produk (SUPERADMIN & ADMIN; ADMIN tanpa field HPP)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail produk.', {
                    type: 'object',
                    properties: { product: { $ref: '#/components/schemas/Product' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateProduct',
            tags: ['Catalog'],
            summary: 'Perbarui produk (ADMIN hanya boleh ubah deskripsi, komposisi, & publikasi)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    product_category_id: uuidSchema(),
                    product_code: {
                        type: 'string',
                        nullable: true,
                        maxLength: 32,
                        pattern: '^[A-Z0-9][A-Z0-9_-]{0,31}$',
                        example: 'P001',
                    },
                    name: { type: 'string' },
                    retail_price: moneySchema('13000.00'),
                    hpp: moneySchema('6000.00'),
                    is_active: { type: 'boolean' },
                    can_sell_individually: { type: 'boolean' },
                    is_published: { type: 'boolean' },
                    description: { type: 'string', nullable: true },
                    composition: { type: 'string', nullable: true },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Produk berhasil diperbarui.', {
                    type: 'object',
                    properties: { product: { $ref: '#/components/schemas/Product' } },
                }),
            },
        }),
    },
    '/api/v1/products/{id}/price-histories': {
        parameters: [pathUuidParam('id', 'UUID produk.')],
        get: op({
            operationId: 'listProductPriceHistories',
            tags: ['Catalog'],
            summary: 'Riwayat perubahan harga jual & HPP produk (SUPERADMIN)',
            parameters: [
                ...stdListParams({ defaultSortOrder: 'desc', includeSearch: false }),
                qParam('from_date', wibDateSchema(), 'Filter tanggal mulai WIB.'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB.'),
            ],
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Riwayat harga produk.', {
                    type: 'object',
                    properties: {
                        price_histories: { type: 'array', items: { $ref: '#/components/schemas/PriceHistoryRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/products/{id}/images': {
        parameters: [pathUuidParam('id', 'UUID produk.')],
        get: op({
            operationId: 'listProductImages',
            tags: ['Media'],
            summary: 'Daftar gambar produk (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Daftar gambar produk.', {
                    type: 'object',
                    required: ['product_id', 'images'],
                    properties: {
                        product_id: uuidSchema(),
                        images: { type: 'array', items: { $ref: '#/components/schemas/MediaImage' } },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'uploadProductImage',
            tags: ['Media'],
            summary: 'Unggah gambar produk ke Cloudinary/storage (SUPERADMIN & ADMIN)',
            requestBody: mediaUploadBody,
            errorCodes: [400, 401, 403, 404, 409, 413, 500],
            responses: {
                201: createdRes('Gambar produk berhasil diunggah.', {
                    type: 'object',
                    properties: { image: { $ref: '#/components/schemas/MediaImage' } },
                }),
                502: { $ref: '#/components/responses/UpstreamGatewayError' },
                504: { $ref: '#/components/responses/UpstreamGatewayError' },
            },
        }),
    },
    '/api/v1/products/{id}/images/{imageId}': {
        parameters: [
            pathUuidParam('id', 'UUID produk.'),
            pathUuidParam('imageId', 'UUID gambar produk.'),
        ],
        patch: op({
            operationId: 'updateProductImage',
            tags: ['Media'],
            summary: 'Ubah urutan atau primary gambar produk (SUPERADMIN & ADMIN)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    is_primary: { type: 'boolean' },
                    position: { type: 'integer', minimum: 0 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Gambar produk berhasil diperbarui.', {
                    type: 'object',
                    properties: { image: { $ref: '#/components/schemas/MediaImage' } },
                }),
            },
        }),
        delete: op({
            operationId: 'deleteProductImage',
            tags: ['Media'],
            summary: 'Hapus gambar produk (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Gambar produk berhasil dihapus.', { $ref: '#/components/schemas/MediaDeleteResult' }),
            },
        }),
    },
    '/api/v1/media/upload': {
        post: op({
            operationId: 'uploadCmsMedia',
            tags: ['Media'],
            summary: 'Unggah gambar generik CMS (events/hero) ke Cloudinary/storage (SUPERADMIN & ADMIN)',
            requestBody: {
                required: true,
                content: {
                    'multipart/form-data': {
                        schema: {
                            type: 'object',
                            required: ['image', 'folder'],
                            properties: {
                                image: {
                                    type: 'string',
                                    format: 'binary',
                                    description: 'File gambar JPEG/PNG/WebP maksimal 5 MB (validasi MIME + magic bytes).',
                                },
                                folder: {
                                    type: 'string',
                                    enum: ['events', 'hero'],
                                    description: 'Folder tujuan upload CMS (events atau hero).',
                                },
                            },
                        },
                    },
                },
            },
            errorCodes: [400, 401, 403, 413, 500],
            responses: {
                201: createdRes('Gambar berhasil diunggah.', {
                    type: 'object',
                    required: ['media'],
                    properties: { media: { $ref: '#/components/schemas/CmsMediaUploadResult' } },
                }),
                502: { $ref: '#/components/responses/UpstreamGatewayError' },
                504: { $ref: '#/components/responses/UpstreamGatewayError' },
            },
        }),
    },
    '/api/v1/snackboxes': {
        get: op({
            operationId: 'listSnackboxes',
            tags: ['Catalog'],
            summary: 'Daftar paket snackbox (SUPERADMIN & ADMIN)',
            parameters: [
                ...stdListParams({ sortFields: ['name', 'created_at', 'updated_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                boolStringParam('is_active', 'Filter status aktif snackbox.'),
                boolStringParam('is_published', 'Filter status publikasi snackbox.'),
            ],
            responses: {
                200: okRes('Daftar snackbox.', {
                    type: 'object',
                    properties: {
                        snackboxes: { type: 'array', items: { $ref: '#/components/schemas/Snackbox' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'createSnackbox',
            tags: ['Catalog'],
            summary: 'Buat paket snackbox baru beserta versi awal (SUPERADMIN)',
            requestBody: jsonBody({
                type: 'object',
                required: ['name', 'packaging_cost', 'items'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string', example: 'Snackbox Hemat A' },
                    packaging_cost: moneySchema('2500.00'),
                    is_active: { type: 'boolean', default: true },
                    is_published: { type: 'boolean', default: false },
                    description: { type: 'string', nullable: true },
                    items: {
                        type: 'array',
                        minItems: 1,
                        items: {
                            type: 'object',
                            required: ['product_id', 'quantity'],
                            additionalProperties: false,
                            properties: {
                                product_id: uuidSchema(),
                                quantity: { type: 'integer', minimum: 1 },
                            },
                        },
                    },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                201: createdRes('Snackbox berhasil dibuat.', {
                    type: 'object',
                    properties: { snackbox: { $ref: '#/components/schemas/Snackbox' } },
                }),
            },
        }),
    },
    '/api/v1/snackboxes/{id}': {
        parameters: [pathUuidParam('id', 'UUID snackbox.')],
        get: op({
            operationId: 'getSnackboxById',
            tags: ['Catalog'],
            summary: 'Detail paket snackbox (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Detail snackbox.', {
                    type: 'object',
                    properties: { snackbox: { $ref: '#/components/schemas/Snackbox' } },
                }),
            },
        }),
        patch: op({
            operationId: 'updateSnackbox',
            tags: ['Catalog'],
            summary: 'Perbarui paket snackbox (SUPERADMIN penuh + versi immutable; ADMIN hanya description & is_published)',
            requestBody: jsonBody({
                type: 'object',
                required: ['version'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string' },
                    packaging_cost: moneySchema('2500.00'),
                    is_active: { type: 'boolean' },
                    is_published: { type: 'boolean' },
                    description: { type: 'string', nullable: true },
                    items: {
                        type: 'array',
                        minItems: 1,
                        items: {
                            type: 'object',
                            required: ['product_id', 'quantity'],
                            additionalProperties: false,
                            properties: {
                                product_id: uuidSchema(),
                                quantity: { type: 'integer', minimum: 1 },
                            },
                        },
                    },
                    version: { type: 'integer', minimum: 1 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Snackbox berhasil diperbarui.', {
                    type: 'object',
                    properties: { snackbox: { $ref: '#/components/schemas/Snackbox' } },
                }),
            },
        }),
    },
    '/api/v1/snackboxes/{id}/versions': {
        parameters: [pathUuidParam('id', 'UUID snackbox.')],
        get: op({
            operationId: 'listSnackboxVersions',
            tags: ['Catalog'],
            summary: 'Riwayat versi komposisi snackbox (SUPERADMIN)',
            parameters: [
                ...stdListParams({ defaultSortOrder: 'desc', includeSearch: false }),
                qParam('from_date', wibDateSchema(), 'Filter tanggal mulai WIB.'),
                qParam('to_date', wibDateSchema(), 'Filter tanggal akhir WIB.'),
            ],
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Riwayat versi snackbox.', {
                    type: 'object',
                    properties: {
                        snackbox_id: uuidSchema(),
                        versions: { type: 'array', items: { $ref: '#/components/schemas/SnackboxVersionRecord' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
            },
        }),
    },
    '/api/v1/snackboxes/{id}/images': {
        parameters: [pathUuidParam('id', 'UUID snackbox.')],
        get: op({
            operationId: 'listSnackboxImages',
            tags: ['Media'],
            summary: 'Daftar gambar snackbox (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Daftar gambar snackbox.', {
                    type: 'object',
                    required: ['snackbox_id', 'images'],
                    properties: {
                        snackbox_id: uuidSchema(),
                        images: { type: 'array', items: { $ref: '#/components/schemas/MediaImage' } },
                    },
                }),
            },
        }),
        post: op({
            operationId: 'uploadSnackboxImage',
            tags: ['Media'],
            summary: 'Unggah gambar snackbox ke Cloudinary/storage (SUPERADMIN & ADMIN)',
            requestBody: mediaUploadBody,
            errorCodes: [400, 401, 403, 404, 409, 413, 500],
            responses: {
                201: createdRes('Gambar snackbox berhasil diunggah.', {
                    type: 'object',
                    properties: { image: { $ref: '#/components/schemas/MediaImage' } },
                }),
                502: { $ref: '#/components/responses/UpstreamGatewayError' },
                504: { $ref: '#/components/responses/UpstreamGatewayError' },
            },
        }),
    },
    '/api/v1/snackboxes/{id}/images/{imageId}': {
        parameters: [
            pathUuidParam('id', 'UUID snackbox.'),
            pathUuidParam('imageId', 'UUID gambar snackbox.'),
        ],
        patch: op({
            operationId: 'updateSnackboxImage',
            tags: ['Media'],
            summary: 'Ubah urutan atau primary gambar snackbox (SUPERADMIN & ADMIN)',
            requestBody: jsonBody({
                type: 'object',
                additionalProperties: false,
                properties: {
                    is_primary: { type: 'boolean' },
                    position: { type: 'integer', minimum: 0 },
                },
            }),
            errorCodes: [400, 401, 403, 404, 409, 500],
            responses: {
                200: okRes('Gambar snackbox berhasil diperbarui.', {
                    type: 'object',
                    properties: { image: { $ref: '#/components/schemas/MediaImage' } },
                }),
            },
        }),
        delete: op({
            operationId: 'deleteSnackboxImage',
            tags: ['Media'],
            summary: 'Hapus gambar snackbox (SUPERADMIN & ADMIN)',
            errorCodes: [400, 401, 403, 404, 500],
            responses: {
                200: okRes('Gambar snackbox berhasil dihapus.', { $ref: '#/components/schemas/MediaDeleteResult' }),
            },
        }),
    },
    '/api/v1/public/catalog/categories': {
        get: op({
            operationId: 'listPublicCatalogCategories',
            tags: ['Public Catalog'],
            summary: 'Daftar kategori aktif katalog publik (tanpa login)',
            security: [],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar kategori katalog publik.', {
                    type: 'object',
                    properties: {
                        categories: {
                            type: 'array',
                            items: { $ref: '#/components/schemas/PublicCategory' },
                        },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/catalog/products': {
        get: op({
            operationId: 'listPublicCatalogProducts',
            tags: ['Public Catalog'],
            summary: 'Daftar produk terpublikasi & dijual satuan untuk katalog WhatsApp (tanpa login)',
            security: [],
            parameters: [
                ...stdListParams({ sortFields: ['name', 'retail_price'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
                qParam('category_id', uuidSchema(), 'Filter UUID kategori produk.'),
            ],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar produk katalog publik.', {
                    type: 'object',
                    properties: {
                        products: { type: 'array', items: { $ref: '#/components/schemas/PublicProduct' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/catalog/best-sellers': {
        get: op({
            operationId: 'listPublicBestSellers',
            tags: ['Public Catalog'],
            summary: 'Daftar produk terlaris terpublikasi berdasarkan penjualan POSTED dalam jendela hari bergulir tanpa angka omzet/qty/HPP (tanpa login)',
            security: [],
            parameters: [
                qParam('limit', { type: 'integer', minimum: 1, maximum: 10, default: 4 }, 'Jumlah maksimum produk terlaris (1-10).'),
                qParam('window_days', { type: 'integer', minimum: 7, maximum: 365, default: 90 }, 'Jendela hari bergulir (7-365) dihitung mundur dari tanggal transaksi POSTED terakhir.'),
            ],
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar produk terlaris katalog publik.', {
                    type: 'object',
                    properties: {
                        products: { type: 'array', items: { $ref: '#/components/schemas/PublicProduct' } },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/catalog/snackbox-items': {
        get: op({
            operationId: 'listPublicSnackboxItems',
            tags: ['Public Catalog'],
            summary: 'Daftar item pilihan isian snackbox custom yang aktif & terpublikasi tanpa harga/HPP internal (tanpa login)',
            security: [],
            parameters: stdListParams({ sortFields: ['name'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar item isian snackbox katalog publik.', {
                    type: 'object',
                    properties: {
                        items: { type: 'array', items: { $ref: '#/components/schemas/PublicSnackboxItem' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/catalog/products/{id}': {
        parameters: [pathUuidParam('id', 'UUID produk.')],
        get: op({
            operationId: 'getPublicCatalogProductById',
            tags: ['Public Catalog'],
            summary: 'Detail produk katalog publik (tanpa login, bebas HPP)',
            security: [],
            errorCodes: [400, 404, 500],
            responses: {
                200: okRes('Detail produk katalog publik.', {
                    type: 'object',
                    properties: { product: { $ref: '#/components/schemas/PublicProduct' } },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/catalog/snackboxes': {
        get: op({
            operationId: 'listPublicCatalogSnackboxes',
            tags: ['Public Catalog'],
            summary: 'Daftar snackbox terpublikasi dengan seluruh komponen aktif (tanpa login)',
            security: [],
            parameters: stdListParams({ sortFields: ['name', 'created_at'], defaultSortBy: 'name', defaultSortOrder: 'asc' }),
            errorCodes: [400, 500],
            responses: {
                200: okRes('Daftar snackbox katalog publik.', {
                    type: 'object',
                    properties: {
                        snackboxes: { type: 'array', items: { $ref: '#/components/schemas/PublicSnackbox' } },
                        pagination: { $ref: '#/components/schemas/PaginationMeta' },
                    },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
    '/api/v1/public/catalog/snackboxes/{id}': {
        parameters: [pathUuidParam('id', 'UUID snackbox.')],
        get: op({
            operationId: 'getPublicCatalogSnackboxById',
            tags: ['Public Catalog'],
            summary: 'Detail snackbox katalog publik (tanpa login, bebas HPP/packaging_cost)',
            security: [],
            errorCodes: [400, 404, 500],
            responses: {
                200: okRes('Detail snackbox katalog publik.', {
                    type: 'object',
                    properties: { snackbox: { $ref: '#/components/schemas/PublicSnackbox' } },
                }),
                429: { $ref: '#/components/responses/RateLimitError' },
                503: { $ref: '#/components/responses/UpstreamUnavailableError' },
            },
        }),
    },
};

module.exports = paths;

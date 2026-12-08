const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ALLOWED_ENV_BASENAMES = new Set([
    '.env.example',
    '.env.test.example',
    '.env.production.example',
]);

const FORBIDDEN_SECRET_EXT_REGEX = /\.(dump|pem|key|p12|pfx)$/i;

const SCANNABLE_EXT_REGEX = /\.(js|mjs|cjs|ts|tsx|jsx|json|yml|yaml|md|sql|example|sh|ps1)$/i;

const SAFE_URL_PLACEHOLDERS = [
    'localhost',
    '127.0.0.1',
    '[::1]',
    'change_me',
    '<user>',
    '<password>',
    '<ep-host>',
    'example',
    'dummy',
    'placeholder',
    'ep-your-project',
    'ep-demo',
    'ep.neon.tech',
    'ak_bakery_test',
    'ak_bakery_app',
    'ak_bakery_prod',
    'ak_prod',
    'ak_ci_app',
    'rediss://...',
    'postgresql://user:',
    ':secret@host',
];

const DUMMY_DS_TOKEN_EXAMPLE = 'ak_ds_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function isPlaceholderUrl(rawMatch) {
    const lower = rawMatch.toLowerCase();
    return SAFE_URL_PLACEHOLDERS.some((token) => lower.includes(token));
}

function scanTrackedFiles({
    files,
    readFile = (relPath) => fs.readFileSync(relPath, 'utf8'),
} = {}) {
    const findings = [];

    for (const rawPath of files || []) {
        const relPath = String(rawPath).replace(/\\/g, '/');
        const baseName = path.posix.basename(relPath);

        if (/^\.env(\..+)?$/i.test(baseName) && !ALLOWED_ENV_BASENAMES.has(baseName)) {
            findings.push({
                rule: 'forbidden_env_file',
                file: relPath,
                detail: `File environment "${baseName}" tidak boleh terlacak di Git.`,
            });
            continue;
        }

        if (FORBIDDEN_SECRET_EXT_REGEX.test(relPath)) {
            findings.push({
                rule: 'forbidden_artifact_ext',
                file: relPath,
                detail: 'Artifact backup atau file kunci privat tidak boleh terlacak di Git.',
            });
            continue;
        }

        if (!SCANNABLE_EXT_REGEX.test(relPath)) {
            continue;
        }

        const content = readFile(relPath);
        if (typeof content !== 'string' || content.length === 0) {
            continue;
        }

        if (/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/.test(content)) {
            findings.push({
                rule: 'private_key_block',
                file: relPath,
                detail: 'Blok PRIVATE KEY terdeteksi pada file terlacak.',
            });
        }

        if (/\bxkeysib-[a-f0-9]{40,}\b/i.test(content)) {
            findings.push({
                rule: 'brevo_api_key',
                file: relPath,
                detail: 'Pola API key Brevo live terdeteksi pada file terlacak.',
            });
        }

        const isTestFile = /(?:^|\/)tests\//.test(relPath);
        if (!isTestFile) {
            const dsMatches = content.match(/\bak_ds_[0-9a-f]{64}\b/g) || [];
            if (dsMatches.some((token) => token !== DUMMY_DS_TOKEN_EXAMPLE)) {
                findings.push({
                    rule: 'service_credential_token',
                    file: relPath,
                    detail: 'Token kredensial layanan 64-hex terdeteksi di luar folder tests/.',
                });
            }
        }

        const urlMatches = content.match(
            /(?:postgres(?:ql)?|rediss?):\/\/[^:\s/@"'`]+:[^@\s/"'`]+@[^\s/"'`)]+/gi
        );
        if (urlMatches) {
            for (const urlMatch of urlMatches) {
                if (!isPlaceholderUrl(urlMatch)) {
                    findings.push({
                        rule: 'remote_connection_secret',
                        file: relPath,
                        detail: 'URL koneksi database/Redis non-placeholder dengan kredensial terdeteksi.',
                    });
                    break;
                }
            }
        }
    }

    return findings;
}

function listGitTrackedFiles(repoRoot) {
    const raw = execFileSync('git', ['ls-files', '-z'], {
        cwd: repoRoot,
        encoding: 'utf8',
    });
    return raw.split('\0').filter(Boolean);
}

function main() {
    const repoRoot = path.resolve(__dirname, '../..');
    const trackedFiles = listGitTrackedFiles(repoRoot);
    const findings = scanTrackedFiles({
        files: trackedFiles,
        readFile: (relPath) => {
            const absPath = path.resolve(repoRoot, relPath);
            if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
                return '';
            }
            return fs.readFileSync(absPath, 'utf8');
        },
    });

    if (findings.length > 0) {
        console.error(`SECRET HYGIENE SCAN GAGAL (${findings.length} temuan):`);
        for (const f of findings) {
            console.error(`- [${f.rule}] ${f.file}: ${f.detail}`);
        }
        process.exitCode = 1;
        return;
    }

    console.log(
        JSON.stringify({
            status: 'ok',
            scanned_tracked_files: trackedFiles.length,
            findings: 0,
        })
    );
}

if (require.main === module) {
    main();
}

module.exports = {
    ALLOWED_ENV_BASENAMES,
    isPlaceholderUrl,
    scanTrackedFiles,
    listGitTrackedFiles,
    main,
};

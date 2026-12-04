const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    isValidDateString,
    getTodayWib,
    formatDateToWib,
    isFutureWibDate,
    assertNotFutureWibDate,
    getWibDayStart,
    getNextWibMidnight,
    buildHalfOpenEventRange,
    isInstantInHalfOpenRange,
} = require('../../src/utils/wibDate.util');

describe('wibDate.util', () => {
    it('isValidDateString menerima tanggal kalender valid termasuk tahun kabisat dan menolak tanggal tidak valid', () => {
        assert.equal(isValidDateString('2024-02-29'), true);
        assert.equal(isValidDateString('2026-12-04'), true);

        assert.equal(isValidDateString('2025-02-29'), false);
        assert.equal(isValidDateString('2026-04-31'), false);
        assert.equal(isValidDateString('2026-13-01'), false);
        assert.equal(isValidDateString('2026-00-10'), false);
        assert.equal(isValidDateString('2026-12-4'), false);
        assert.equal(isValidDateString('04-12-2026'), false);
        assert.equal(isValidDateString(null), false);
    });

    it('formatDateToWib dan getTodayWib menghormati batas pergantian hari 17:00 UTC (00:00 WIB)', () => {
        const beforeMidnightWib = new Date('2026-12-04T16:59:59.999Z');
        const atMidnightWib = new Date('2026-12-04T17:00:00.000Z');

        assert.equal(formatDateToWib(beforeMidnightWib), '2026-12-04');
        assert.equal(formatDateToWib(atMidnightWib), '2026-12-05');
        assert.equal(getTodayWib(atMidnightWib), '2026-12-05');
    });

    it('isFutureWibDate dan assertNotFutureWibDate menolak tanggal masa depan menurut WIB', () => {
        const nowAt1705Utc = new Date('2026-12-04T17:05:00.000Z'); // 2026-12-05 00:05 WIB

        assert.equal(isFutureWibDate('2026-12-04', nowAt1705Utc), false);
        assert.equal(isFutureWibDate('2026-12-05', nowAt1705Utc), false);
        assert.equal(isFutureWibDate('2026-12-06', nowAt1705Utc), true);

        assert.doesNotThrow(() => assertNotFutureWibDate('2026-12-05', nowAt1705Utc));
        assert.throws(
            () => assertNotFutureWibDate('2026-12-06', nowAt1705Utc, 'Tanggal invoice'),
            (err) => err.statusCode === 400 && err.message.includes('Tanggal invoice')
        );
    });

    it('getWibDayStart, getNextWibMidnight, buildHalfOpenEventRange, dan isInstantInHalfOpenRange menerapkan [start, end)', () => {
        const start = getWibDayStart('2026-12-04');
        const nextMidnight = getNextWibMidnight('2026-12-04');

        assert.equal(start.toISOString(), '2026-12-03T17:00:00.000Z');
        assert.equal(nextMidnight.toISOString(), '2026-12-04T17:00:00.000Z');

        const range = buildHalfOpenEventRange({ startsAt: '2026-12-04', endsAt: '2026-12-05' });
        assert.equal(range.startsAt.toISOString(), '2026-12-03T17:00:00.000Z');
        assert.equal(range.endsAt.toISOString(), '2026-12-05T17:00:00.000Z');

        // Start inklusif, 1ms sebelum akhir inklusif, exact end eksklusif
        assert.equal(isInstantInHalfOpenRange(range.startsAt, range.startsAt, range.endsAt), true);
        assert.equal(
            isInstantInHalfOpenRange(new Date(range.endsAt.getTime() - 1), range.startsAt, range.endsAt),
            true
        );
        assert.equal(isInstantInHalfOpenRange(range.endsAt, range.startsAt, range.endsAt), false);

        assert.throws(
            () => buildHalfOpenEventRange({
                startsAt: '2026-12-05T10:00:00+07:00',
                endsAt: '2026-12-05T10:00:00+07:00',
            }),
            (err) => err.statusCode === 400
        );
    });

    it('menolak ISO rollover kalender, string tanpa zona waktu, jam/offset invalid, dan menerima ISO valid ber-TZ', () => {
        for (const badTs of [
            '2026-02-30T00:00:00+07:00',
            '2026-12-04T23:00:00',
            '2026-12-04T25:00:00Z',
            '2026-12-04T10:00:00+25:00',
            '2026-12-04T10:00:00+14:30',
        ]) {
            assert.throws(() => formatDateToWib(badTs), (err) => err.statusCode === 400);
            assert.throws(
                () => buildHalfOpenEventRange({ startsAt: badTs, endsAt: '2026-12-10' }),
                (err) => err.statusCode === 400
            );
        }

        assert.equal(formatDateToWib('2026-12-04T16:59:59.999Z'), '2026-12-04');
        assert.equal(formatDateToWib('2026-12-04T23:30:00+0700'), '2026-12-04');
        assert.equal(formatDateToWib('2026-12-04T17:00:00+00:00'), '2026-12-05');
    });
});

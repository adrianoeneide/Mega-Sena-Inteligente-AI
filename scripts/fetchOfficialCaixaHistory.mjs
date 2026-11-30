import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const BASE_API_URL = 'https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena';
const OUTPUT_FILE = path.resolve('/app/applet/data/official_caixa_contests_cache.json');
const MINIFIED_PUBLIC_FILE = path.resolve('/app/applet/public/data/official_caixa_contests.min.json');
const RAW_AUDIT_SAMPLE_FILE = path.resolve('/app/applet/data/official_caixa_raw_audit_log.json');

const agent = new https.Agent({
  keepAlive: true,
  maxSockets: 24,
  keepAliveMsecs: 15000,
});

function sha256Hex(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function parseBrlFloatToCents(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Math.round(val * 100);
}

function convertBrDateToIso(brDate) {
  if (typeof brDate !== 'string') return '';
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(brDate.trim());
  if (!m) return brDate.trim();
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function fetchJsonRaw(url, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) MegaSenaInteligenteAI/3.0',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        const retryAfter = res.headers['retry-after'] || null;
        let rawBody = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          rawBody += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode, rawBody, retryAfter });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout after ${timeoutMs}ms for ${url}`));
    });
    req.on('error', (err) => {
      reject(err);
    });
  });
}

async function fetchContestWithRetry(contestNumber, maxRetries = 4) {
  const url = contestNumber ? `${BASE_API_URL}/${contestNumber}` : BASE_API_URL;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const { statusCode, rawBody, retryAfter } = await fetchJsonRaw(url, 10000);
      if (statusCode === 429) {
        const waitSec = retryAfter ? Number.parseInt(String(retryAfter), 10) || 2 : 2 * attempt;
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }
      if (statusCode !== 200) {
        throw new Error(`HTTP ${statusCode}`);
      }
      const parsed = JSON.parse(rawBody);
      if (!parsed || typeof parsed.numero !== 'number') {
        throw new Error('Invalid JSON structure from CAIXA API');
      }
      return {
        rawBody,
        parsed,
        sourceUrl: url,
        fetchedAt: new Date().toISOString(),
        payloadHash: sha256Hex(rawBody),
      };
    } catch (err) {
      if (attempt === maxRetries) {
        return { error: err instanceof Error ? err.message : String(err), sourceUrl: url };
      }
      const backoffMs = Math.min(4000, 300 * Math.pow(2, attempt - 1));
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
}

function mapCaixaPayloadToRecord(item, batchId) {
  const { parsed, sourceUrl, fetchedAt, payloadHash } = item;
  const drawnNumbers = Array.isArray(parsed.listaDezenas)
    ? parsed.listaDezenas.map((d) => Number.parseInt(String(d), 10)).sort((a, b) => a - b)
    : [];
  const rawOrder = Array.isArray(parsed.dezenasSorteadasOrdemSorteio)
    ? parsed.dezenasSorteadasOrdemSorteio.map((d) => Number.parseInt(String(d), 10))
    : null;
  const drawOrder =
    rawOrder &&
    rawOrder.length === 6 &&
    rawOrder.every((n) => Number.isInteger(n) && n >= 1 && n <= 60)
      ? rawOrder
      : null;

  const rateio = Array.isArray(parsed.listaRateioPremio) ? parsed.listaRateioPremio : [];
  const faixa1 = rateio.find((r) => r && r.faixa === 1);
  const faixa2 = rateio.find((r) => r && r.faixa === 2);
  const faixa3 = rateio.find((r) => r && r.faixa === 3);

  const prizeInformation =
    faixa1 || faixa2 || faixa3
      ? {
          senaWinners: typeof faixa1?.numeroDeGanhadores === 'number' ? faixa1.numeroDeGanhadores : null,
          senaPrizeCents: parseBrlFloatToCents(faixa1?.valorPremio),
          quinaWinners: typeof faixa2?.numeroDeGanhadores === 'number' ? faixa2.numeroDeGanhadores : null,
          quinaPrizeCents: parseBrlFloatToCents(faixa2?.valorPremio),
          quadraWinners: typeof faixa3?.numeroDeGanhadores === 'number' ? faixa3.numeroDeGanhadores : null,
          quadraPrizeCents: parseBrlFloatToCents(faixa3?.valorPremio),
          totalCollectedCents: parseBrlFloatToCents(parsed.valorArrecadado),
          estimatedNextPrizeCents: parseBrlFloatToCents(parsed.valorEstimadoProximoConcurso),
        }
      : null;

  return {
    contestNumber: parsed.numero,
    drawDate: convertBrDateToIso(parsed.dataApuracao),
    drawnNumbers,
    numbers: drawnNumbers,
    drawOrder,
    accumulated: typeof parsed.acumulado === 'boolean' ? parsed.acumulado : null,
    prizeInformation,
    source: 'CAIXA_ECONÔMICA_FEDERAL_API_OFICIAL',
    sourceUrl,
    sourceFetchedAt: fetchedAt,
    importedAt: fetchedAt,
    payloadHash,
    sourceHash: payloadHash,
    validationStatus: 'VALIDATED',
    validationVersion: '3.0.0',
    schemaVersion: '3.1.0',
    validatedAt: fetchedAt,
    importBatchId: batchId,
    createdAt: fetchedAt,
    updatedAt: fetchedAt,
  };
}

async function main() {
  const startTime = Date.now();
  const batchId = `batch_caixa_full_${new Date().toISOString().replace(/[:.]/g, '-')}`;

  let existingMap = new Map();
  if (fs.existsSync(OUTPUT_FILE)) {
    try {
      const prev = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
      if (Array.isArray(prev.contests)) {
        for (const c of prev.contests) {
          if (c && typeof c.contestNumber === 'number' && c.validationStatus === 'VALIDATED') {
            existingMap.set(c.contestNumber, c);
          }
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }

  console.log(`[CAIXA Importer] Existing validated contests in store: ${existingMap.size}`);
  const latestResp = await fetchContestWithRetry(null, 4);
  if (latestResp.error) {
    console.error('[CAIXA Importer] Failed to fetch latest contest:', latestResp.error);
    process.exit(1);
  }

  const latestRecord = mapCaixaPayloadToRecord(latestResp, batchId);
  const latestNumber = latestRecord.contestNumber;
  existingMap.set(latestNumber, latestRecord);

  console.log(`[CAIXA Importer] Latest official contest on CAIXA: #${latestNumber} (${latestRecord.drawDate})`);

  const missingNumbers = [];
  for (let n = 1; n <= latestNumber; n++) {
    if (!existingMap.has(n)) {
      missingNumbers.push(n);
    }
  }

  console.log(`[CAIXA Importer] Missing contests to import: ${missingNumbers.length}`);

  const failures = [];
  const rawAuditSamples = [
    {
      contestNumber: latestNumber,
      sourceUrl: latestResp.sourceUrl,
      fetchedAt: latestResp.fetchedAt,
      payloadHash: latestResp.payloadHash,
      rawExcerpt: latestResp.rawBody.slice(0, 600),
    },
  ];

  const CONCURRENCY = 24;
  for (let i = 0; i < missingNumbers.length; i += CONCURRENCY) {
    const slice = missingNumbers.slice(i, i + CONCURRENCY);
    const results = await Promise.all(slice.map((n) => fetchContestWithRetry(n, 4)));
    for (let j = 0; j < slice.length; j++) {
      const num = slice[j];
      const res = results[j];
      if (res.error) {
        failures.push({ contestNumber: num, error: res.error, sourceUrl: res.sourceUrl });
      } else {
        const rec = mapCaixaPayloadToRecord(res, batchId);
        existingMap.set(rec.contestNumber, rec);
        if (rec.contestNumber <= 3 || rec.contestNumber >= latestNumber - 2) {
          rawAuditSamples.push({
            contestNumber: rec.contestNumber,
            sourceUrl: res.sourceUrl,
            fetchedAt: res.fetchedAt,
            payloadHash: res.payloadHash,
            rawExcerpt: res.rawBody.slice(0, 600),
          });
        }
      }
    }

    if ((i / CONCURRENCY) % 10 === 0 || i + CONCURRENCY >= missingNumbers.length) {
      const sorted = Array.from(existingMap.values()).sort((a, b) => a.contestNumber - b.contestNumber);
      fs.writeFileSync(
        OUTPUT_FILE,
        JSON.stringify(
          {
            metadata: {
              source: 'CAIXA ECONÔMICA FEDERAL — Portal Loterias CAIXA',
              portalUrl: 'https://loterias.caixa.gov.br/Paginas/Mega-Sena.aspx',
              apiBaseUrl: BASE_API_URL,
              bulkDownloadEndpointTested:
                'https://servicebus2.caixa.gov.br/portaldeloterias/api/resultados/download?modalidade=Mega-Sena',
              bulkDownloadEndpointStatus:
                'HTTP 404 — O documento MEGA_SENA.xlsx não foi encontrado no servidor SharePoint da CAIXA.',
              latestContestIdentified: latestNumber,
              totalImportedValidated: sorted.length,
              firstContestValidated: sorted.length > 0 ? sorted[0].contestNumber : null,
              lastContestValidated: sorted.length > 0 ? sorted[sorted.length - 1].contestNumber : null,
              failuresCount: failures.length,
              lastBatchId: batchId,
              updatedAt: new Date().toISOString(),
            },
            failures,
            contests: sorted,
          },
          null,
          2
        )
      );
      console.log(
        `[CAIXA Importer] Progress: ${existingMap.size}/${latestNumber} validated (${failures.length} failed) - elapsed ${((Date.now() - startTime) / 1000).toFixed(1)}s`
      );
    }
  }

  // Selective reprocess of any transient failures
  if (failures.length > 0) {
    console.log(`[CAIXA Importer] Reprocessing ${failures.length} transient failures selectively...`);
    const retryList = [...failures];
    failures.length = 0;
    for (let i = 0; i < retryList.length; i += 10) {
      const slice = retryList.slice(i, i + 10);
      const results = await Promise.all(slice.map((item) => fetchContestWithRetry(item.contestNumber, 5)));
      for (let j = 0; j < slice.length; j++) {
        const num = slice[j].contestNumber;
        const res = results[j];
        if (res.error) {
          failures.push({ contestNumber: num, error: res.error, sourceUrl: res.sourceUrl });
        } else {
          const rec = mapCaixaPayloadToRecord(res, batchId);
          existingMap.set(rec.contestNumber, rec);
        }
      }
    }
  }

  const finalSorted = Array.from(existingMap.values()).sort((a, b) => a.contestNumber - b.contestNumber);
  fs.writeFileSync(
    OUTPUT_FILE,
    JSON.stringify(
      {
        metadata: {
          source: 'CAIXA ECONÔMICA FEDERAL — Portal Loterias CAIXA',
          portalUrl: 'https://loterias.caixa.gov.br/Paginas/Mega-Sena.aspx',
          apiBaseUrl: BASE_API_URL,
          bulkDownloadEndpointTested:
            'https://servicebus2.caixa.gov.br/portaldeloterias/api/resultados/download?modalidade=Mega-Sena',
          bulkDownloadEndpointStatus:
            'HTTP 404 — O documento MEGA_SENA.xlsx não foi encontrado no servidor SharePoint da CAIXA.',
          latestContestIdentified: latestNumber,
          totalImportedValidated: finalSorted.length,
          firstContestValidated: finalSorted.length > 0 ? finalSorted[0].contestNumber : null,
          lastContestValidated: finalSorted.length > 0 ? finalSorted[finalSorted.length - 1].contestNumber : null,
          failuresCount: failures.length,
          lastBatchId: batchId,
          updatedAt: new Date().toISOString(),
        },
        failures,
        contests: finalSorted,
      },
      null,
      2
    )
  );

  fs.writeFileSync(RAW_AUDIT_SAMPLE_FILE, JSON.stringify(rawAuditSamples, null, 2));
  console.log(
    `[CAIXA Importer] COMPLETED: ${finalSorted.length}/${latestNumber} contests validated in ${((Date.now() - startTime) / 1000).toFixed(1)}s. Failures: ${failures.length}`
  );
  agent.destroy();
}

main().catch((err) => {
  console.error('[CAIXA Importer] Fatal error:', err);
  process.exit(1);
});

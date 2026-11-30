/**
 * MÓDULO 2: DATA — Contrato e Validador Idempotente de Importação de Resultados Oficiais (Seção 8)
 *
 * Prepara a arquitetura extensível para importação de resultados oficiais da CAIXA sem presumir
 * API pública mágica e sem gerar resultados fictícios para preencher lacunas.
 *
 * Regras implementadas:
 * - Valida número do concurso, data ISO, 6 dezenas distintas entre 01 e 60, integridade da origem e duplicidade
 * - Importação estritamente idempotente
 * - Resultados de origem ainda não verificada recebem status PENDING_VALIDATION
 */

import { ValidationStatus } from '../../core/AppConfig';
import { Concurso } from '../../domain/models/Entities';
import {
  ImportBatchReport,
  OfficialResultImporterServiceContract,
  RawContestImportPayload,
} from '../../domain/services/FutureServiceContracts';
import { DomainValidators } from '../../domain/validators/DomainValidators';

export class OfficialResultImporterService implements OfficialResultImporterServiceContract {
  public async validateAndStageImport(
    payloads: readonly RawContestImportPayload[],
    existingContests: readonly Concurso[],
    sourceVerified: boolean
  ): Promise<ImportBatchReport> {
    let importedValidatedCount = 0;
    let markedPendingValidationCount = 0;
    let skippedDuplicateCount = 0;
    let rejectedInvalidCount = 0;
    const auditErrors: string[] = [];

    const stagedContests: Concurso[] = [...existingContests];
    const nowIso = new Date().toISOString();

    for (const item of payloads) {
      // Idempotência: se o mesmo contestId e mesmo hash já existem, ignora sem duplicar e sem erro
      const alreadyExistsSameHash = stagedContests.some(
        (existing) =>
          existing.contestId === item.contestId && existing.sourceHash === item.rawPayloadHash
      );
      if (alreadyExistsSameHash) {
        skippedDuplicateCount++;
        continue;
      }

      // Verifica se contestId já existe com hash divergente
      const duplicateContestId = stagedContests.some(
        (existing) => existing.contestId === item.contestId
      );
      if (duplicateContestId) {
        rejectedInvalidCount++;
        auditErrors.push(
          `Conflito de integridade no concurso ${item.contestId}: já existe registro com hash distinto.`
        );
        continue;
      }

      const assignedStatus = sourceVerified
        ? ValidationStatus.VALIDATED
        : ValidationStatus.PENDING_VALIDATION;

      const sortedNumbers = [...item.numbers].sort((a, b) => a - b);

      const candidate: Partial<Concurso> = {
        contestId: item.contestId,
        contestDate: item.contestDate,
        numbers: sortedNumbers as unknown as readonly [
          number,
          number,
          number,
          number,
          number,
          number
        ],
        source: item.sourceUrlOrIdentifier,
        importedAt: nowIso,
        validatedAt: sourceVerified ? nowIso : null,
        validationStatus: assignedStatus,
        sourceHash: item.rawPayloadHash,
      };

      const validation = DomainValidators.validateConcurso(candidate, stagedContests);
      if (!validation.valid) {
        rejectedInvalidCount++;
        auditErrors.push(
          `Concurso ${String(item.contestId)} rejeitado: ${validation.errors.join(' ')}`
        );
        continue;
      }

      stagedContests.push(candidate as Concurso);
      if (assignedStatus === ValidationStatus.VALIDATED) {
        importedValidatedCount++;
      } else {
        markedPendingValidationCount++;
      }
    }

    return {
      totalReceived: payloads.length,
      importedValidatedCount,
      markedPendingValidationCount,
      skippedDuplicateCount,
      rejectedInvalidCount,
      auditErrors,
    };
  }
}

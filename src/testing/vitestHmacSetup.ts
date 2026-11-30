/**
 * Harness exclusivo do executor Vitest (Fase 6.2.2).
 * Gera um segredo efêmero aleatório por processo de teste quando `VITEST === 'true'`
 * e nenhum segredo explícito foi fornecido, preservando o comportamento fail-closed
 * em produção e nos testes específicos de ausência/fraqueza de segredo HMAC.
 */
import crypto from 'node:crypto';

if (
  process.env.VITEST === 'true' &&
  (!process.env.COMBINATORIAL_AUTH_HMAC_SECRET ||
    process.env.COMBINATORIAL_AUTH_HMAC_SECRET.trim().length === 0)
) {
  process.env.COMBINATORIAL_AUTH_HMAC_SECRET = crypto.randomBytes(32).toString('base64url');
}

/**
 * Serviços atendidos pelo `/antes-da-sessao` e o artista padrão de cada um.
 *
 * Vive aqui, sem diretiva 'use server'/'use client', pelo mesmo motivo do
 * `job-status.ts`: constante exportada de módulo 'use server' vira `undefined`
 * no client. Page (server), form (client) e action importam daqui.
 *
 * Os valores batem com o que a RPC `submit_anamnese` aceita em
 * `payload.service_type` (fora disso ela levanta `invalid_service_type`).
 *
 * Não confundir com o `SERVICE_TYPES` do admin (`admin-jobs.ts`), que lista
 * todos os tipos de job do CRM. Este aqui é só o recorte do formulário.
 */
export const ANAMNESE_SERVICES = ['tattoo', 'piercing'] as const

export type AnamneseService = (typeof ANAMNESE_SERVICES)[number]

/**
 * Artista que nasce no job quando a anamnese é enviada. Derivado SEMPRE no
 * servidor (a RPC não deduz artista pelo serviço: piercing sem `artist` nasceria
 * `julio`). Valores em minúsculas, como a RPC grava.
 *
 * Ponto de extensão (NÃO implementado): guest por link (`?artista=`). Quando
 * existir, a action resolve o artista a partir de uma lista fechada de guests e
 * cai neste mapa quando o parâmetro faltar ou for inválido. Nunca aceitar
 * artista livre vindo do client.
 */
export const DEFAULT_ARTIST_BY_SERVICE: Record<AnamneseService, string> = {
  tattoo: 'julio',
  piercing: 'lethicia',
}

export function defaultArtistFor(service: AnamneseService): string {
  return DEFAULT_ARTIST_BY_SERVICE[service]
}

export function isAnamneseService(value: unknown): value is AnamneseService {
  return (
    typeof value === 'string' &&
    (ANAMNESE_SERVICES as readonly string[]).includes(value)
  )
}

/**
 * Parser do parâmetro `?servico=` do link. Qualquer coisa fora da lista
 * (ausente, vazio, array, valor desconhecido) devolve `null` = serviço
 * indefinido, e o form mostra a tela de escolha.
 */
export function parseServiceParam(raw: unknown): AnamneseService | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim().toLowerCase()
  return isAnamneseService(v) ? v : null
}

import { getAnamneseProfileByPhone, submitAnamnese } from '@/app/actions/anamnese'
import { parseServiceParam } from '@/lib/domain/service'
import { AnamneseForm } from './AnamneseForm'

// `?servico=piercing` | `?servico=tattoo` abre direto no ramo. Ausente ou
// inválido = null → o form mostra a tela de escolha.
export default async function AntesDaSessaoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { servico } = await searchParams
  return (
    <AnamneseForm
      initialService={parseServiceParam(servico)}
      getProfileAction={getAnamneseProfileByPhone}
      submitAction={submitAnamnese}
    />
  )
}

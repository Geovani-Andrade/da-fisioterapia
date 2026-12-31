// Endereço do paciente em partes separadas (cidade, bairro, rua, número e
// ponto de referência), para localizar sem demora na consulta domiciliar.
// O campo antigo `endereco` (texto único) continua existindo: guardamos nele
// o endereço montado, para telas antigas e cadastros antigos seguirem certos.

export interface EnderecoPartes {
  cidade: string;
  bairro: string;
  rua: string;
  numero: string;
  pontoReferencia: string;
}

export const ENDERECO_VAZIO: EnderecoPartes = {
  cidade: 'Itajubá',
  bairro: '',
  rua: '',
  numero: '',
  pontoReferencia: '',
};

/** Monta o endereço em uma linha: "Rua X, 123 - Bairro, Cidade (ref.: ...)" */
export function montarEndereco(partes: EnderecoPartes): string | null {
  const ruaNumero = [partes.rua.trim(), partes.numero.trim()]
    .filter(Boolean)
    .join(', ');
  const principal = [ruaNumero, partes.bairro.trim(), partes.cidade.trim()]
    .filter(Boolean)
    .join(' - ');
  const referencia = partes.pontoReferencia.trim();
  if (!principal && !referencia) return null;
  if (!principal) return `Ref.: ${referencia}`;
  return referencia ? `${principal} (ref.: ${referencia})` : principal;
}

/** Endereço para exibir: partes novas se existirem; senão o texto antigo. */
export function enderecoParaExibir(paciente: {
  endereco?: string | null;
  cidade?: string | null;
  bairro?: string | null;
  rua?: string | null;
  numero?: string | null;
  ponto_referencia?: string | null;
}): string | null {
  const montado = montarEndereco({
    cidade: paciente.cidade ?? '',
    bairro: paciente.bairro ?? '',
    rua: paciente.rua ?? '',
    numero: paciente.numero ?? '',
    pontoReferencia: paciente.ponto_referencia ?? '',
  });
  // Só usa o montado se tiver rua/bairro de verdade (cidade sozinha não é
  // endereço); senão mostra o texto antigo como estava.
  if (montado && (paciente.rua?.trim() || paciente.bairro?.trim())) {
    return montado;
  }
  return paciente.endereco?.trim() || montado;
}

/** Link "Abrir no mapa" (busca do Google Maps pelo endereço montado). */
export function linkMapa(endereco: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco)}`;
}

/**
 * Confere os campos essenciais do endereço domiciliar.
 * Retorna a mensagem de erro, ou null se estiver tudo certo.
 */
export function validarEnderecoDomiciliar(
  partes: EnderecoPartes,
): string | null {
  if (!partes.cidade.trim()) return 'Informe a cidade do paciente.';
  if (!partes.bairro.trim()) return 'Informe o bairro do paciente.';
  if (!partes.rua.trim()) return 'Informe a rua do paciente.';
  if (!partes.numero.trim()) return 'Informe o número da casa do paciente.';
  return null;
}

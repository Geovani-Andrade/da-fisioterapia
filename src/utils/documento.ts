// CPF/CNPJ: máscara ao digitar e validação dos dígitos verificadores.
// O documento é salvo formatado (exibição direta na nota fiscal).

export function formatarCpfCnpj(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  return d
    .replace(/(\d{2})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1/$2')
    .replace(/(\d{4})(\d{1,2})$/, '$1-$2');
}

function cpfValido(d: string): boolean {
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const pos of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < pos; i++) soma += Number(d[i]) * (pos + 1 - i);
    const digito = ((soma * 10) % 11) % 10;
    if (digito !== Number(d[pos])) return false;
  }
  return true;
}

function cnpjValido(d: string): boolean {
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const pesos = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const pos of [12, 13]) {
    let soma = 0;
    for (let i = 0; i < pos; i++) soma += Number(d[i]) * pesos[13 - pos + i];
    const resto = soma % 11;
    const digito = resto < 2 ? 0 : 11 - resto;
    if (digito !== Number(d[pos])) return false;
  }
  return true;
}

/**
 * Retorna o documento formatado, null se vazio, ou undefined se inválido.
 */
export function validarCpfCnpj(valor: string): string | null | undefined {
  const d = valor.replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 11 && cpfValido(d)) return formatarCpfCnpj(d);
  if (d.length === 14 && cnpjValido(d)) return formatarCpfCnpj(d);
  return undefined;
}

/** Compara dois documentos só pelos dígitos (formatado ou não). */
export function documentosIguais(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const da = (a ?? '').replace(/\D/g, '');
  const db = (b ?? '').replace(/\D/g, '');
  return da.length > 0 && da === db;
}

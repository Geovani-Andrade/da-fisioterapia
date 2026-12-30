// Máscara e validação de WhatsApp (celular brasileiro).
// Aceita só celular: DDD (2 dígitos) + 9 + 8 dígitos = 11 dígitos.
// Número fixo (8 dígitos sem o 9) não é aceito, pois o campo é WhatsApp.

export const EXEMPLO_WHATSAPP = '(35) 9 9999-9999';

export const MENSAGEM_WHATSAPP_INCOMPLETO =
  `Confira o WhatsApp: digite o DDD e o número completo, com o 9 na frente. Exemplo: ${EXEMPLO_WHATSAPP}.`;

function somenteDigitos(valor: string): string {
  let digitos = valor.replace(/\D/g, '');
  // Remove o código do Brasil se a pessoa colar o número completo (+55...).
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) {
    digitos = digitos.slice(2);
  }
  return digitos.slice(0, 11);
}

/** Formata enquanto digita: (35) 9 9999-9999. */
export function formatarWhatsApp(valor: string): string {
  const digitos = somenteDigitos(valor);
  if (digitos.length === 0) return '';
  if (digitos.length <= 2) return `(${digitos}`;
  const ddd = digitos.slice(0, 2);
  const resto = digitos.slice(2);
  if (resto.length <= 1) return `(${ddd}) ${resto}`;
  if (digitos.length === 11) {
    // Celular completo: (35) 9 9999-9999
    return `(${ddd}) ${resto.slice(0, 1)} ${resto.slice(1, 5)}-${resto.slice(5)}`;
  }
  if (resto.length <= 5) return `(${ddd}) ${resto}`;
  return `(${ddd}) ${resto.slice(0, 5)}-${resto.slice(5)}`;
}

/**
 * Retorna a mensagem de erro em português, ou null se estiver válido
 * (ou vazio e não obrigatório).
 */
export function validarWhatsApp(
  valor: string,
  { obrigatorio = false }: { obrigatorio?: boolean } = {},
): string | null {
  const bruto = valor.replace(/\D/g, '');
  if (bruto.length === 0) {
    return obrigatorio
      ? `Informe o WhatsApp com DDD. Exemplo: ${EXEMPLO_WHATSAPP}.`
      : null;
  }
  const digitos = somenteDigitos(valor);
  if (bruto.length > 13 || (bruto.length > 11 && !bruto.startsWith('55'))) {
    return `O WhatsApp tem números demais. ${MENSAGEM_WHATSAPP_INCOMPLETO}`;
  }
  if (digitos.length < 11) {
    return MENSAGEM_WHATSAPP_INCOMPLETO;
  }
  const ddd = digitos.slice(0, 2);
  if (!/^[1-9][1-9]$/.test(ddd)) {
    return `Confira o DDD do WhatsApp (os dois primeiros números). Exemplo: ${EXEMPLO_WHATSAPP}.`;
  }
  if (digitos[2] !== '9') {
    return `Falta o 9 na frente do número do WhatsApp. Exemplo: ${EXEMPLO_WHATSAPP}.`;
  }
  return null;
}

// Contato do Geovani (desenvolvedor/gestor da clínica) para assuntos de
// horários, agenda e valores. É o mesmo número já usado na loja dele.
// Pacientes são direcionados à sua fisioterapeuta para o atendimento em si;
// este contato é para a parte administrativa.
export const WHATSAPP_GEOVANI = '35998549075';

export function urlWhatsAppGeovani(): string {
  const digitos = WHATSAPP_GEOVANI.replace(/\D/g, '');
  const numero = digitos.startsWith('55') ? digitos : `55${digitos}`;
  const mensagem =
    'Olá, Geovani! Vim pelo sistema da DA Fisioterapia e gostaria de falar sobre horários, agenda ou valores.';
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}

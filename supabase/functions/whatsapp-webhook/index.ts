import { createClient } from "npm:@supabase/supabase-js@2";

// Webhook oficial do WhatsApp (Meta Cloud API).
//
// Responsabilidades desta função:
// - responder ao desafio de verificação da Meta (GET);
// - validar a assinatura dos eventos (POST), quando o segredo do app
//   estiver configurado;
// - processar respostas aos botões do lembrete de sessão;
// - acompanhar entrega/leitura/falha das mensagens enviadas;
// - aceitar comandos de texto somente de números da equipe;
// - saudar quem escreve pela primeira vez no dia (1x a cada 24h);
// - avisar a fisioterapeuta no WhatsApp quando o paciente pede
//   remarcar/cancelar (texto livre; se a janela de 24h estiver
//   fechada, modelo utilidade "aviso_sessao_equipe").
//
// Nenhum segredo fica no código: tudo vem das variáveis de ambiente
// (Secrets) da Edge Function no Supabase.

const VERIFY_TOKEN = Deno.env.get("WHATSAPP_VERIFY_TOKEN") ?? "";
const APP_SECRET = Deno.env.get("WHATSAPP_APP_SECRET") ?? "";
const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const GRAPH_API_VERSION =
  Deno.env.get("WHATSAPP_GRAPH_API_VERSION") ?? "v21.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

type Registro = Record<string, unknown>;

type AcaoBotao = "confirmar" | "remarcar" | "cancelar";

const CONFIRMACAO_POR_ACAO: Record<AcaoBotao, string> = {
  confirmar: "confirmado",
  remarcar: "remarcar_solicitado",
  cancelar: "cancelar_solicitado",
};

const STATUS_LEMBRETE_POR_EVENTO: Record<string, string> = {
  sent: "enviado",
  delivered: "entregue",
  read: "lido",
  failed: "falhou",
};

const ORDEM_STATUS_LEMBRETE: Record<string, number> = {
  enviado: 1,
  entregue: 2,
  lido: 3,
};

let supabaseClient: ReturnType<typeof createClient> | null = null;

function getSupabase() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("supabase_nao_configurado");
  }

  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return supabaseClient;
}

function comoRegistro(valor: unknown): Registro | null {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor)
    ? valor as Registro
    : null;
}

function comoLista(valor: unknown): unknown[] {
  return Array.isArray(valor) ? valor : [];
}

function comoTexto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

/**
 * Gera as formas equivalentes de um telefone brasileiro para comparação.
 *
 * A Meta entrega o remetente com DDI 55 e, normalmente, o nono dígito.
 * Já o cadastro do paciente pode estar sem DDI e/ou sem o nono dígito.
 * Por isso comparamos conjuntos de variantes, sempre no formato
 * DDD + número (sem DDI), com e sem o 9 inicial do celular.
 */
function variantesTelefone(valor: string | null | undefined): Set<string> {
  const variantes = new Set<string>();
  if (!valor) return variantes;

  let digitos = somenteDigitos(valor);
  if (digitos.startsWith("00")) digitos = digitos.slice(2);

  let nacional = digitos;
  if (
    digitos.startsWith("55") &&
    (digitos.length === 12 || digitos.length === 13)
  ) {
    nacional = digitos.slice(2);
  }

  if (nacional.length !== 10 && nacional.length !== 11) {
    // Número fora do padrão brasileiro esperado: só casa se for idêntico.
    if (digitos) variantes.add(digitos);
    return variantes;
  }

  variantes.add(nacional);

  const ddd = nacional.slice(0, 2);
  const assinante = nacional.slice(2);

  if (assinante.length === 9 && assinante.startsWith("9")) {
    variantes.add(`${ddd}${assinante.slice(1)}`);
  } else if (assinante.length === 8) {
    variantes.add(`${ddd}9${assinante}`);
  }

  return variantes;
}

function telefonesEquivalentes(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const variantesA = variantesTelefone(a);
  const variantesB = variantesTelefone(b);

  for (const variante of variantesA) {
    if (variantesB.has(variante)) return true;
  }
  return false;
}

function numeroEhDaEquipe(remetente: string): boolean {
  const configurados = (Deno.env.get("WHATSAPP_NUMEROS_EQUIPE") ?? "")
    .split(",")
    .map((numero) => numero.trim())
    .filter(Boolean);

  return configurados.some((numero) =>
    telefonesEquivalentes(remetente, numero)
  );
}

function compararTextoSeguro(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  let diferenca = bytesA.length ^ bytesB.length;
  const tamanho = Math.max(bytesA.length, bytesB.length);

  for (let i = 0; i < tamanho; i++) {
    diferenca |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }

  return diferenca === 0;
}

async function assinaturaValida(
  corpoBruto: string,
  cabecalhoAssinatura: string | null,
): Promise<boolean> {
  if (!APP_SECRET) {
    // Sem o segredo do app não há como provar que o evento veio da
    // Meta: recusa (fecha a porta) em vez de aceitar qualquer um.
    // Configure WHATSAPP_APP_SECRET antes de assinar o webhook.
    console.error(
      "WHATSAPP_APP_SECRET não configurado; evento recusado.",
    );
    return false;
  }

  if (!cabecalhoAssinatura?.startsWith("sha256=")) return false;

  const assinaturaRecebida = cabecalhoAssinatura.slice("sha256=".length)
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(assinaturaRecebida)) return false;

  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(APP_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const assinatura = await crypto.subtle.sign(
    "HMAC",
    chave,
    new TextEncoder().encode(corpoBruto),
  );
  const assinaturaEsperada = Array.from(new Uint8Array(assinatura))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return compararTextoSeguro(assinaturaRecebida, assinaturaEsperada);
}

/**
 * Reserva o evento em whatsapp_eventos antes de processá-lo.
 * Retorna false quando a Meta reenviou um evento já tratado.
 *
 * Para mensagens, a chave é o próprio wamid. Para avisos de entrega,
 * o mesmo wamid aparece em sent/delivered/read; nesses casos a chave
 * inclui o tipo do aviso, senão o primeiro aviso bloquearia os demais.
 */
async function reservarEvento(chave: string, tipo: string): Promise<boolean> {
  const { error } = await getSupabase()
    .from("whatsapp_eventos")
    .insert({ wamid: chave, tipo });

  if (!error) return true;
  if (error.code === "23505") return false;

  console.error("Falha ao reservar evento do WhatsApp.", {
    codigo: error.code ?? "desconhecido",
  });
  throw new Error("falha_reserva_evento");
}

async function enviarTextoWhatsApp(
  destinatario: string,
  texto: string,
): Promise<boolean> {
  return (await enviarTextoDetalhado(destinatario, texto)).ok;
}

/** Como enviarTextoWhatsApp, mas devolve o código de erro da Meta. */
async function enviarTextoDetalhado(
  destinatario: string,
  texto: string,
): Promise<{ ok: boolean; codigoMeta: number | null }> {
  const para = somenteDigitos(destinatario);

  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID || !para) {
    console.warn("Envio de resposta do WhatsApp não configurado.");
    return { ok: false, codigoMeta: null };
  }

  try {
    const resposta = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: para,
          type: "text",
          text: {
            preview_url: false,
            body: texto,
          },
        }),
      },
    );

    if (!resposta.ok) {
      // Só o código do erro (ex. 131047 = janela de 24h fechada);
      // nunca o corpo inteiro, que pode conter identificadores.
      const corpo = comoRegistro(await resposta.json().catch(() => null));
      const erro = comoRegistro(corpo?.error);
      const codigo = typeof erro?.code === "number" ? erro.code : null;
      console.error("Meta recusou o envio de resposta do WhatsApp.", {
        status: resposta.status,
        codigo_meta: codigo,
      });
      return { ok: false, codigoMeta: codigo };
    }

    return { ok: true, codigoMeta: null };
  } catch {
    console.error("Falha de rede ao enviar resposta do WhatsApp.");
    return { ok: false, codigoMeta: null };
  }
}

/** Telefone no formato que a Meta espera: 55 + DDD + número. */
function telefoneParaMeta(valor: string): string {
  const digitos = somenteDigitos(valor);
  if (digitos.startsWith("55") && digitos.length >= 12) return digitos;
  return `55${digitos}`;
}

/**
 * Aviso para a fisioterapeuta quando o paciente pede remarcar ou
 * cancelar. Primeiro texto livre (só passa com janela de 24h aberta,
 * ou seja, se a fisio escreveu para a clínica no último dia); se a
 * Meta recusar por janela fechada (131047), usa o modelo utilidade
 * aprovado "aviso_sessao_equipe". Em modo de teste, só envia se o
 * número da fisio estiver em WHATSAPP_NUMEROS_TESTE; senão registra
 * que o aviso foi segurado e não envia nada.
 */
async function avisarFisioterapeuta(
  atendimento: Registro,
  acao: "remarcar" | "cancelar",
): Promise<void> {
  const paciente = comoRegistro(atendimento.pacientes);
  const fisioId = paciente ? comoTexto(paciente.fisioterapeuta_id) : "";
  if (!fisioId) {
    console.warn("Aviso à fisio não enviado: paciente sem fisioterapeuta.");
    return;
  }

  const { data: perfilBruto } = await getSupabase()
    .from("perfis")
    .select("nome_completo, telefone")
    .eq("id", fisioId)
    .maybeSingle();
  const perfil = comoRegistro(perfilBruto);
  const telefoneFisio = perfil ? comoTexto(perfil.telefone) : "";
  if (!telefoneFisio || somenteDigitos(telefoneFisio).length < 10) {
    console.warn("Aviso à fisio não enviado: perfil sem telefone válido.");
    return;
  }

  const modoTeste =
    (Deno.env.get("WHATSAPP_MODO_TESTE") ?? "true").trim().toLowerCase() !==
      "false";
  if (modoTeste) {
    const numerosTeste = (Deno.env.get("WHATSAPP_NUMEROS_TESTE") ?? "")
      .split(",").map((n) => n.trim()).filter(Boolean);
    if (!numerosTeste.some((n) => telefonesEquivalentes(telefoneFisio, n))) {
      console.log(
        "Aviso à fisio segurado pelo modo de teste (número fora da lista).",
      );
      return;
    }
  }

  const nomeFisio = (perfil ? comoTexto(perfil.nome_completo) : "")
    .trim().split(/\s+/)[0] || "equipe";
  const nomePaciente = (paciente ? comoTexto(paciente.nome_completo) : "")
    .trim() || "Um paciente";
  const dataHora = comoTexto(atendimento.data_hora);
  const dataTexto = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit",
  }).format(new Date(dataHora));
  const horaTexto = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit",
    hour12: false,
  }).format(new Date(dataHora));

  const texto = `Olá, ${nomeFisio}! ${nomePaciente} pediu para ${acao} ` +
    `a sessão de ${dataTexto} às ${horaTexto}. ` +
    "Veja na Agenda da Viver Melhor para resolver.";

  const tentativa = await enviarTextoDetalhado(telefoneFisio, texto);
  if (tentativa.ok) return;
  // 131047 = fora da janela de 24h; outros erros não adianta modelo.
  if (tentativa.codigoMeta !== 131047) {
    console.error("Aviso à fisio falhou sem ser janela fechada.", {
      codigo_meta: tentativa.codigoMeta,
    });
    return;
  }

  const parametro = (valor: string, reserva: string) =>
    valor.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim() ||
    reserva;
  try {
    const resposta = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: telefoneParaMeta(telefoneFisio),
          type: "template",
          template: {
            name: "aviso_sessao_equipe",
            language: { code: "pt_BR" },
            components: [{
              type: "body",
              parameters: [
                { type: "text", text: parametro(nomeFisio, "equipe") },
                { type: "text", text: parametro(nomePaciente, "Um paciente") },
                { type: "text", text: acao },
                { type: "text", text: parametro(dataTexto, "data combinada") },
                { type: "text", text: parametro(horaTexto, "horário combinado") },
              ],
            }],
          },
        }),
      },
    );
    if (!resposta.ok) {
      const corpo = comoRegistro(await resposta.json().catch(() => null));
      const erro = comoRegistro(corpo?.error);
      console.error("Meta recusou o modelo de aviso à fisio.", {
        status: resposta.status,
        codigo_meta: typeof erro?.code === "number" ? erro.code : null,
      });
    }
  } catch {
    console.error("Falha de rede ao enviar modelo de aviso à fisio.");
  }
}

function formatarDataHoraBR(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "";

  const dataFormatada = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
  }).format(data);
  const horaFormatada = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(data);

  return `${dataFormatada} às ${horaFormatada}`;
}

function telefoneDoPaciente(atendimento: Registro): string[] {
  const telefones: string[] = [];
  const relacao = atendimento.pacientes;
  const pacientes = Array.isArray(relacao)
    ? relacao
    : relacao
    ? [relacao]
    : [];

  for (const pacienteBruto of pacientes) {
    const paciente = comoRegistro(pacienteBruto);
    const telefone = paciente ? comoTexto(paciente.telefone) : "";
    if (telefone) telefones.push(telefone);
  }

  return telefones;
}

async function processarBotao(
  mensagem: Registro,
  payload: string,
): Promise<void> {
  const remetente = comoTexto(mensagem.from);
  const correspondencia = payload.trim().match(
    /^(confirmar|remarcar|cancelar):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
  );

  if (!correspondencia) {
    console.warn("Botão do WhatsApp com payload não reconhecido.");
    return;
  }

  const acao = correspondencia[1].toLowerCase() as AcaoBotao;
  const atendimentoId = correspondencia[2];
  const supabase = getSupabase();

  const { data: atendimentoBruto, error: erroBusca } = await supabase
    .from("atendimentos")
    .select(
      "id, paciente_id, data_hora, status, confirmacao_status, confirmacao_resolvido_em, pacientes(nome_completo, telefone, fisioterapeuta_id)",
    )
    .eq("id", atendimentoId)
    .maybeSingle();

  if (erroBusca) {
    console.error("Falha ao localizar atendimento do botão.", {
      codigo: erroBusca.code ?? "desconhecido",
    });
    throw new Error("falha_busca_atendimento");
  }

  const atendimento = comoRegistro(atendimentoBruto);
  if (!atendimento) {
    await enviarTextoWhatsApp(
      remetente,
      "Obrigado pela resposta. Não localizamos essa sessão aqui; por favor, fale com a equipe para confirmarmos.",
    );
    return;
  }

  const telefoneConfere = telefoneDoPaciente(atendimento).some((telefone) =>
    telefonesEquivalentes(remetente, telefone)
  );

  if (!telefoneConfere) {
    // Não altera a agenda quando quem tocou não é o telefone cadastrado
    // do paciente. A resposta não revela dados do cadastro.
    await enviarTextoWhatsApp(
      remetente,
      "Obrigado pela resposta. Não conseguimos validar este telefone no cadastro da sessão; por favor, fale com a equipe para confirmarmos.",
    );
    return;
  }

  const statusAtendimento = comoTexto(atendimento.status);
  if (statusAtendimento === "cancelado" || statusAtendimento === "faltou") {
    await enviarTextoWhatsApp(
      remetente,
      "Obrigado pela resposta. Essa sessão não está mais ativa na agenda; se precisar, fale com a equipe.",
    );
    return;
  }

  const agora = new Date().toISOString();
  const confirmacaoStatus = CONFIRMACAO_POR_ACAO[acao];

  const { error: erroAtendimento } = await supabase
    .from("atendimentos")
    .update({
      confirmacao_status: confirmacaoStatus,
      confirmacao_em: agora,
      // Novo pedido reabre a fila da equipe (remarcar/cancelar).
      confirmacao_resolvido_em: null,
    })
    .eq("id", atendimentoId);

  if (erroAtendimento) {
    console.error("Falha ao gravar confirmação do atendimento.", {
      codigo: erroAtendimento.code ?? "desconhecido",
    });
    throw new Error("falha_confirmacao_atendimento");
  }

  // Atualiza o lembrete correspondente. O upsert também cria o registro
  // se, por algum motivo, o envio não tiver sido gravado antes.
  const { error: erroLembrete } = await supabase
    .from("whatsapp_lembretes")
    .upsert(
      {
        atendimento_id: atendimentoId,
        paciente_id: comoTexto(atendimento.paciente_id) || null,
        telefone: somenteDigitos(remetente),
        resposta: acao,
        resposta_em: agora,
      },
      { onConflict: "atendimento_id" },
    );

  if (erroLembrete) {
    console.error("Falha ao gravar resposta no lembrete.", {
      codigo: erroLembrete.code ?? "desconhecido",
    });
    throw new Error("falha_resposta_lembrete");
  }

  const quando = formatarDataHoraBR(comoTexto(atendimento.data_hora));
  const complemento = quando ? ` (${quando})` : "";

  const textos: Record<AcaoBotao, string> = {
    confirmar:
      `Obrigado! Sua sessão${complemento} está confirmada. Te esperamos!`,
    remarcar:
      `Obrigado! Recebemos seu pedido para remarcar a sessão${complemento}. A equipe entrará em contato para encontrar um novo horário.`,
    cancelar:
      `Obrigado! Recebemos seu pedido de cancelamento da sessão${complemento}. A equipe entrará em contato para confirmar.`,
  };

  await enviarTextoWhatsApp(remetente, textos[acao]);

  // Avisa a fisio em remarcar/cancelar. Se o mesmo pedido já estava
  // aberto (toque repetido), não avisa de novo.
  if (acao === "remarcar" || acao === "cancelar") {
    const jaEstavaAberto =
      comoTexto(atendimento.confirmacao_status) === confirmacaoStatus &&
      !atendimento.confirmacao_resolvido_em;
    if (!jaEstavaAberto) {
      await avisarFisioterapeuta(atendimento, acao);
    }
  }
}

async function processarStatus(statusBruto: unknown): Promise<void> {
  const statusEvento = comoRegistro(statusBruto);
  if (!statusEvento) return;

  const wamid = comoTexto(statusEvento.id);
  const tipoEvento = comoTexto(statusEvento.status).toLowerCase();
  const novoStatus = STATUS_LEMBRETE_POR_EVENTO[tipoEvento];

  if (!wamid || !novoStatus) return;

  const deveProcessar = await reservarEvento(
    `${wamid}:status:${tipoEvento}`,
    `status:${tipoEvento}`,
  );
  if (!deveProcessar) return;

  const supabase = getSupabase();
  const { data: lembreteBruto, error: erroBusca } = await supabase
    .from("whatsapp_lembretes")
    .select("id, status")
    .eq("wamid", wamid)
    .maybeSingle();

  if (erroBusca) {
    console.error("Falha ao localizar lembrete pelo wamid.", {
      codigo: erroBusca.code ?? "desconhecido",
    });
    throw new Error("falha_busca_lembrete");
  }

  const lembrete = comoRegistro(lembreteBruto);
  if (!lembrete) return;

  const statusAtual = comoTexto(lembrete.status);
  if (statusAtual === novoStatus) return;

  // Avisos podem chegar fora de ordem: nunca rebaixa lido/entregue.
  // "falhou" só substitui um lembrete que ainda constava apenas enviado.
  if (novoStatus === "falhou") {
    if (statusAtual !== "enviado") return;
  } else if (
    (ORDEM_STATUS_LEMBRETE[novoStatus] ?? 0) <=
      (ORDEM_STATUS_LEMBRETE[statusAtual] ?? 0)
  ) {
    return;
  }

  const { error: erroAtualizacao } = await supabase
    .from("whatsapp_lembretes")
    .update({ status: novoStatus })
    .eq("id", comoTexto(lembrete.id))
    .eq("status", statusAtual);

  if (erroAtualizacao) {
    console.error("Falha ao atualizar status do lembrete.", {
      codigo: erroAtualizacao.code ?? "desconhecido",
    });
    throw new Error("falha_status_lembrete");
  }
}

function parseDataBR(dataTexto?: string): {
  dia: string;
  mes: string;
  ano: string;
} {
  if (!dataTexto) {
    const partes = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date()).split("/");
    return { dia: partes[0], mes: partes[1], ano: partes[2] };
  }

  const [diaBruto, mesBruto, anoBruto] = dataTexto.split("/");
  const ano = anoBruto
    ? anoBruto.length === 2
      ? `20${anoBruto}`
      : anoBruto
    : String(new Date().getFullYear());

  return {
    dia: diaBruto.padStart(2, "0"),
    mes: mesBruto.padStart(2, "0"),
    ano,
  };
}

function escaparBuscaIlike(texto: string): string {
  return texto.replace(/[\\%_]/g, "\\$&");
}

async function buscarPacienteUnico(nome: string) {
  const { data, error } = await getSupabase()
    .from("pacientes")
    .select(
      "id, nome_completo, telefone, tipo_atendimento, valor_sessao",
    )
    .ilike("nome_completo", `%${escaparBuscaIlike(nome)}%`)
    .limit(2);

  if (error) {
    console.error("Falha ao buscar paciente para comando da equipe.", {
      codigo: error.code ?? "desconhecido",
    });
    throw new Error("falha_busca_paciente");
  }

  const pacientes = (data ?? [])
    .map((item: unknown) => comoRegistro(item))
    .filter((item: Registro | null): item is Registro => item !== null);

  return pacientes;
}

const TEXTO_AJUDA_EQUIPE = [
  "Comandos disponíveis:",
  "• cadastrar Nome telefone NUMERO valor VALOR [clinica|domiciliar]",
  "• agendar Nome dia DD/MM hora HH:MM",
  "• listar [DD/MM]",
  "• cancelar Nome dia DD/MM hora HH:MM",
].join("\n");

async function processarComandoEquipe(
  remetente: string,
  textoOriginal: string,
): Promise<void> {
  const texto = textoOriginal.trim();
  const supabase = getSupabase();

  const cadastrar = texto.match(
    /^cadastrar\s+(.+?)\s+telefone\s+([\d\s()+-]+)\s+valor\s+([\d.,]+)(?:\s+(domiciliar|clinica|clínica))?$/i,
  );
  if (cadastrar) {
    const nome = cadastrar[1].trim();
    const telefone = somenteDigitos(cadastrar[2]);
    const valorTexto = cadastrar[3].includes(",")
      ? cadastrar[3].replace(/\./g, "").replace(",", ".")
      : cadastrar[3];
    const valor = Number.parseFloat(valorTexto);
    const tipo = cadastrar[4]?.toLowerCase().startsWith("domiciliar")
      ? "domiciliar"
      : "clinica";

    if (!nome || telefone.length < 10 || !Number.isFinite(valor) || valor <= 0) {
      await enviarTextoWhatsApp(
        remetente,
        "Não consegui cadastrar: confira nome, telefone e valor.",
      );
      return;
    }

    const { error } = await supabase.from("pacientes").insert({
      nome_completo: nome,
      telefone,
      valor_sessao: valor,
      tipo_atendimento: tipo,
      ativo: true,
    });

    if (error) {
      console.error("Falha ao cadastrar paciente por comando.", {
        codigo: error.code ?? "desconhecido",
      });
      await enviarTextoWhatsApp(
        remetente,
        "Não consegui cadastrar o paciente. Confira os dados e tente novamente.",
      );
      return;
    }

    await enviarTextoWhatsApp(
      remetente,
      `Paciente cadastrado: ${nome} (${tipo}).`,
    );
    return;
  }

  const agendar = texto.match(
    /^agendar\s+(.+?)\s+(?:dia\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(?:hora\s+|as\s+|às\s+)?(\d{1,2}:\d{2})$/i,
  );
  if (agendar) {
    const nomeBusca = agendar[1].trim();
    const { dia, mes, ano } = parseDataBR(agendar[2]);
    const [horaBruta, minutoBruto] = agendar[3].split(":");
    const hora = horaBruta.padStart(2, "0");
    const minuto = minutoBruto.padStart(2, "0");
    const dataHora = new Date(`${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`);

    if (Number.isNaN(dataHora.getTime())) {
      await enviarTextoWhatsApp(remetente, "Data ou hora inválida.");
      return;
    }

    const pacientes = await buscarPacienteUnico(nomeBusca);
    if (pacientes.length === 0) {
      await enviarTextoWhatsApp(remetente, "Paciente não encontrado.");
      return;
    }
    if (pacientes.length > 1) {
      await enviarTextoWhatsApp(
        remetente,
        "Encontrei mais de um paciente com esse nome. Escreva o nome mais completo.",
      );
      return;
    }

    const paciente = pacientes[0];
    const inicioJanela = new Date(dataHora.getTime() - 49 * 60 * 1000)
      .toISOString();
    const fimJanela = new Date(dataHora.getTime() + 50 * 60 * 1000)
      .toISOString();

    const { data: conflitos, error: erroConflito } = await supabase
      .from("atendimentos")
      .select("id")
      .gte("data_hora", inicioJanela)
      .lt("data_hora", fimJanela)
      .neq("status", "cancelado")
      .neq("status", "faltou")
      .limit(1);

    if (erroConflito) {
      console.error("Falha ao conferir conflito de agenda.", {
        codigo: erroConflito.code ?? "desconhecido",
      });
      throw new Error("falha_conflito_agenda");
    }

    if ((conflitos ?? []).length > 0) {
      await enviarTextoWhatsApp(
        remetente,
        `Horário ocupado em ${dia}/${mes}/${ano} às ${hora}:${minuto}.`,
      );
      return;
    }

    const { error } = await supabase.from("atendimentos").insert({
      paciente_id: comoTexto(paciente.id),
      paciente_telefone: comoTexto(paciente.telefone) || null,
      data_hora: dataHora.toISOString(),
      duracao_minutos: 50,
      tipo_atendimento: comoTexto(paciente.tipo_atendimento) || "clinica",
      // Convenção atual do sistema: sessão futura também nasce "realizado"
      // e a tela deriva "Agendado" pela data/hora.
      status: "realizado",
      valor: Number(paciente.valor_sessao ?? 0),
      pago: false,
    });

    if (error) {
      console.error("Falha ao agendar por comando.", {
        codigo: error.code ?? "desconhecido",
      });
      await enviarTextoWhatsApp(
        remetente,
        "Não consegui agendar. Confira os dados e tente novamente.",
      );
      return;
    }

    await enviarTextoWhatsApp(
      remetente,
      `Atendimento agendado para ${comoTexto(paciente.nome_completo)} em ${dia}/${mes}/${ano} às ${hora}:${minuto}.`,
    );
    return;
  }

  const listar = texto.match(
    /^(?:listar|agenda)(?:\s+(?:dia\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))?$/i,
  );
  if (listar) {
    const { dia, mes, ano } = parseDataBR(listar[1]);
    const { data, error } = await supabase
      .from("atendimentos")
      .select("id, data_hora, tipo_atendimento, pacientes(nome_completo)")
      .gte("data_hora", `${ano}-${mes}-${dia}T00:00:00-03:00`)
      .lte("data_hora", `${ano}-${mes}-${dia}T23:59:59-03:00`)
      .neq("status", "cancelado")
      .neq("status", "faltou")
      .order("data_hora", { ascending: true });

    if (error) {
      console.error("Falha ao listar agenda por comando.", {
        codigo: error.code ?? "desconhecido",
      });
      await enviarTextoWhatsApp(
        remetente,
        "Não consegui consultar a agenda agora.",
      );
      return;
    }

    const atendimentos = (data ?? [])
      .map((item: unknown) => comoRegistro(item))
      .filter((item: Registro | null): item is Registro => item !== null);

    if (atendimentos.length === 0) {
      await enviarTextoWhatsApp(
        remetente,
        `Nenhum atendimento em ${dia}/${mes}/${ano}.`,
      );
      return;
    }

    const linhas = atendimentos.map((atendimento: Registro) => {
      const relacao = atendimento.pacientes;
      const pacienteBruto = Array.isArray(relacao) ? relacao[0] : relacao;
      const paciente = comoRegistro(pacienteBruto);
      const nome = paciente
        ? comoTexto(paciente.nome_completo) || "Paciente"
        : "Paciente";
      const quando = formatarDataHoraBR(comoTexto(atendimento.data_hora));
      const hora = quando.split(" às ")[1] ?? quando;
      return `• ${hora} — ${nome} (${comoTexto(atendimento.tipo_atendimento)})`;
    });

    await enviarTextoWhatsApp(
      remetente,
      `Agenda de ${dia}/${mes}/${ano}:\n${linhas.join("\n")}`,
    );
    return;
  }

  const cancelar = texto.match(
    /^cancelar\s+(.+?)\s+(?:dia\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:hora\s+|as\s+|às\s+)?(\d{1,2}:\d{2}))?$/i,
  );
  if (cancelar) {
    const nomeBusca = cancelar[1].trim();
    const { dia, mes, ano } = parseDataBR(cancelar[2]);
    const horaTexto = cancelar[3];

    if (!horaTexto) {
      await enviarTextoWhatsApp(
        remetente,
        "Para cancelar com segurança, informe também a hora: cancelar Nome dia DD/MM hora HH:MM.",
      );
      return;
    }

    const pacientes = await buscarPacienteUnico(nomeBusca);
    if (pacientes.length === 0) {
      await enviarTextoWhatsApp(remetente, "Paciente não encontrado.");
      return;
    }
    if (pacientes.length > 1) {
      await enviarTextoWhatsApp(
        remetente,
        "Encontrei mais de um paciente com esse nome. Escreva o nome mais completo.",
      );
      return;
    }

    const [horaBruta, minutoBruto] = horaTexto.split(":");
    const hora = horaBruta.padStart(2, "0");
    const minuto = minutoBruto.padStart(2, "0");
    const dataHora = new Date(`${ano}-${mes}-${dia}T${hora}:${minuto}:00-03:00`);

    const { data: encontrados, error: erroBusca } = await supabase
      .from("atendimentos")
      .select("id")
      .eq("paciente_id", comoTexto(pacientes[0].id))
      .eq("data_hora", dataHora.toISOString())
      .neq("status", "cancelado")
      .limit(2);

    if (erroBusca) {
      console.error("Falha ao localizar atendimento para cancelar.", {
        codigo: erroBusca.code ?? "desconhecido",
      });
      throw new Error("falha_busca_cancelamento");
    }

    const atendimentos = encontrados ?? [];
    if (atendimentos.length === 0) {
      await enviarTextoWhatsApp(
        remetente,
        `Nenhum atendimento encontrado em ${dia}/${mes}/${ano} às ${hora}:${minuto}.`,
      );
      return;
    }
    if (atendimentos.length > 1) {
      await enviarTextoWhatsApp(
        remetente,
        "Encontrei mais de um atendimento nesse horário. Resolva pela tela da agenda para não cancelar o errado.",
      );
      return;
    }

    const atendimento = comoRegistro(atendimentos[0]);
    if (!atendimento) return;

    // Cancelar aqui só muda o status; o registro continua no histórico.
    const { error } = await supabase
      .from("atendimentos")
      .update({ status: "cancelado" })
      .eq("id", comoTexto(atendimento.id));

    if (error) {
      console.error("Falha ao cancelar atendimento por comando.", {
        codigo: error.code ?? "desconhecido",
      });
      await enviarTextoWhatsApp(
        remetente,
        "Não consegui cancelar agora. Tente pela tela da agenda.",
      );
      return;
    }

    await enviarTextoWhatsApp(
      remetente,
      `Atendimento cancelado em ${dia}/${mes}/${ano} às ${hora}:${minuto}.`,
    );
    return;
  }

  await enviarTextoWhatsApp(remetente, TEXTO_AJUDA_EQUIPE);
}


/** Reconhece resposta escrita simples do paciente. */
function acaoDoTexto(texto: string): AcaoBotao | null {
  const limpo = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[!.,]+$/g, "");
  if (["confirmar", "confirmo", "confirmado"].includes(limpo)) {
    return "confirmar";
  }
  if (
    ["remarcar", "quero remarcar", "preciso remarcar"].includes(limpo)
  ) {
    return "remarcar";
  }
  if (
    ["cancelar", "quero cancelar", "preciso cancelar"].includes(limpo)
  ) {
    return "cancelar";
  }
  return null;
}

/**
 * Paciente respondeu escrevendo (sem tocar no botão): acha a próxima
 * sessão dele (até 7 dias) pelo telefone cadastrado e aplica a ação.
 * Sem sessão localizada, responde pedindo para falar com a equipe —
 * nunca inventa nem cancela sozinho.
 */
async function processarTextoPaciente(
  remetente: string,
  acao: AcaoBotao,
): Promise<void> {
  const supabase = getSupabase();
  const agora = new Date();
  const limite = new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000);

  const { data: atendimentos, error } = await supabase
    .from("atendimentos")
    .select(
      "id, paciente_id, data_hora, status, pacientes(telefone)",
    )
    .gte("data_hora", agora.toISOString())
    .lte("data_hora", limite.toISOString())
    .neq("status", "cancelado")
    .neq("status", "faltou")
    .order("data_hora", { ascending: true })
    .limit(50);

  if (error) {
    console.error("Falha ao buscar sessão para resposta escrita.", {
      codigo: error.code ?? "desconhecido",
    });
    throw new Error("falha_busca_texto_paciente");
  }

  const candidatos = (atendimentos ?? [])
    .map((item: unknown) => comoRegistro(item))
    .filter((item: Registro | null): item is Registro => item !== null)
    .filter((item: Registro) =>
      telefoneDoPaciente(item).some((telefone) =>
        telefonesEquivalentes(remetente, telefone)
      )
    );

  if (candidatos.length !== 1) {
    await enviarTextoWhatsApp(
      remetente,
      candidatos.length === 0
        ? "Obrigado pela mensagem. Não localizamos uma sessão próxima para este telefone; por favor, fale com a equipe para confirmarmos."
        : "Obrigado pela mensagem. Você tem mais de uma sessão próxima; por favor, toque no botão do lembrete da sessão certa ou fale com a equipe.",
    );
    return;
  }

  await processarBotao(
    { from: remetente },
    `${acao}:${comoTexto(candidatos[0].id)}`,
  );
}

function payloadDoBotao(mensagem: Registro): string {
  const tipo = comoTexto(mensagem.type);

  if (tipo === "button") {
    const botao = comoRegistro(mensagem.button);
    if (!botao) return "";
    const payload = comoTexto(botao.payload);
    if (payload) return payload;
    // Sem payload personalizado, usa o texto do botão ("Confirmar"...).
    return comoTexto(botao.text);
  }

  // Compatibilidade com botões interativos, caso sejam usados depois.
  if (tipo === "interactive") {
    const interativo = comoRegistro(mensagem.interactive);
    const respostaBotao = interativo
      ? comoRegistro(interativo.button_reply)
      : null;
    return respostaBotao ? comoTexto(respostaBotao.id) : "";
  }

  return "";
}

async function processarMensagem(mensagemBruta: unknown): Promise<void> {
  const mensagem = comoRegistro(mensagemBruta);
  if (!mensagem) return;

  const wamid = comoTexto(mensagem.id);
  const tipo = comoTexto(mensagem.type) || "desconhecido";
  const remetente = comoTexto(mensagem.from);

  if (!wamid || !remetente) {
    console.warn("Mensagem do WhatsApp sem identificador ou remetente.");
    return;
  }

  const deveProcessar = await reservarEvento(wamid, `mensagem:${tipo}`);
  if (!deveProcessar) return;

  const payloadBotao = payloadDoBotao(mensagem);
  if (payloadBotao) {
    if (/^(confirmar|remarcar|cancelar):/i.test(payloadBotao.trim())) {
      await processarBotao(mensagem, payloadBotao);
      return;
    }
    const acaoBotaoTexto = acaoDoTexto(payloadBotao);
    if (acaoBotaoTexto) {
      await processarTextoPaciente(remetente, acaoBotaoTexto);
      return;
    }
    console.warn("Botão do WhatsApp com payload não reconhecido.");
    return;
  }

  if (tipo !== "text") return;

  const textoRegistro = comoRegistro(mensagem.text);
  const texto = textoRegistro ? comoTexto(textoRegistro.body) : "";
  if (!texto.trim()) return;

  // Comandos só existem para números da equipe. Paciente consegue
  // confirmar/remarcar/cancelar a própria próxima sessão escrevendo a
  // palavra; qualquer outro texto recebe a saudação (1x a cada 24h).
  if (numeroEhDaEquipe(remetente)) {
    await processarComandoEquipe(remetente, texto);
    return;
  }

  const acaoTexto = acaoDoTexto(texto);
  if (acaoTexto) {
    await processarTextoPaciente(remetente, acaoTexto);
    return;
  }

  await saudarSePrimeiroContato(remetente);
}

const TEXTO_SAUDACAO = [
  "Olá! Você chegou à Viver Melhor Fisioterapia 🌿",
  "Atendemos em Itajubá e região, na clínica e a domicílio.",
  "Para entrar na lista de espera ou agendar, é só acessar: https://vivermelhorfisio.com.br",
  "Se preferir, escreva por aqui que a equipe responde nesta conversa.",
].join("\n");

/**
 * Saudação automática para quem não é equipe e não respondeu a um
 * lembrete: no máximo uma vez a cada 24h por número, controlado na
 * tabela whatsapp_saudacoes (SQL whatsapp_saudacao.sql). Se a tabela
 * ainda não existir, não envia — melhor silêncio do que repetir a
 * saudação a cada mensagem.
 */
async function saudarSePrimeiroContato(remetente: string): Promise<void> {
  const telefone = somenteDigitos(remetente);
  if (!telefone) return;

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("whatsapp_saudacoes")
    .select("ultima_saudacao_em")
    .eq("telefone", telefone)
    .maybeSingle();

  if (error) {
    console.error("Falha ao conferir última saudação do WhatsApp.", {
      codigo: error.code ?? "desconhecido",
    });
    return;
  }

  const ultima = data?.ultima_saudacao_em
    ? new Date(data.ultima_saudacao_em).getTime()
    : 0;
  if (Date.now() - ultima < 24 * 60 * 60 * 1000) return;

  const { error: erroGravar } = await supabase
    .from("whatsapp_saudacoes")
    .upsert(
      { telefone, ultima_saudacao_em: new Date().toISOString() },
      { onConflict: "telefone" },
    );
  if (erroGravar) {
    console.error("Falha ao registrar saudação do WhatsApp.", {
      codigo: erroGravar.code ?? "desconhecido",
    });
    return;
  }

  await enviarTextoWhatsApp(remetente, TEXTO_SAUDACAO);
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const modo = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const desafio = url.searchParams.get("hub.challenge");

    if (
      modo === "subscribe" &&
      VERIFY_TOKEN &&
      token &&
      compararTextoSeguro(token, VERIFY_TOKEN) &&
      desafio !== null
    ) {
      return new Response(desafio, { status: 200 });
    }

    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const corpoBruto = await req.text();

  let assinaturaOk = false;
  try {
    assinaturaOk = await assinaturaValida(
      corpoBruto,
      req.headers.get("x-hub-signature-256"),
    );
  } catch {
    console.error("Falha ao validar assinatura do webhook do WhatsApp.");
    return new Response("Unauthorized", { status: 401 });
  }

  if (!assinaturaOk) {
    return new Response("Unauthorized", { status: 401 });
  }

  let payloadBruto: unknown;
  try {
    payloadBruto = JSON.parse(corpoBruto);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const payload = comoRegistro(payloadBruto);
  if (!payload) return new Response("EVENT_RECEIVED", { status: 200 });

  let houveFalha = false;

  for (const entradaBruta of comoLista(payload.entry)) {
    const entrada = comoRegistro(entradaBruta);
    if (!entrada) continue;

    for (const mudancaBruta of comoLista(entrada.changes)) {
      const mudanca = comoRegistro(mudancaBruta);
      const valor = mudanca ? comoRegistro(mudanca.value) : null;
      if (!valor) continue;

      for (const mensagem of comoLista(valor.messages)) {
        try {
          await processarMensagem(mensagem);
        } catch {
          houveFalha = true;
          console.error("Falha ao processar mensagem do WhatsApp.");
        }
      }

      for (const status of comoLista(valor.statuses)) {
        try {
          await processarStatus(status);
        } catch {
          houveFalha = true;
          console.error("Falha ao processar status do WhatsApp.");
        }
      }
    }
  }

  // 500 faz a Meta tentar de novo. Eventos já reservados são ignorados
  // na repetição pela trava de whatsapp_eventos.
  return new Response(houveFalha ? "Internal Server Error" : "EVENT_RECEIVED", {
    status: houveFalha ? 500 : 200,
  });
});

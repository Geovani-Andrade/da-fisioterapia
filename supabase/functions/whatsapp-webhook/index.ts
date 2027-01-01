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
// - comando por áudio da equipe (v1): agendar paciente já cadastrado,
//   sempre com confirmação Sim/Não antes de gravar na agenda;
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
  "• ou mande um áudio: agendar Nome amanhã às 14h na clínica",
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


// ---------------------------------------------------------------------------
// Comando por áudio da equipe (v2)
//
// A equipe (WHATSAPP_NUMEROS_EQUIPE) manda um áudio para o número da
// clínica; a função baixa o áudio da Meta, transcreve (OpenAI, segredo
// OPENAI_API_KEY) e interpreta três comandos sobre paciente JÁ
// cadastrado: AGENDAR sessão nova, CANCELAR uma sessão existente e
// REMARCAR uma sessão existente para outra data/hora. Nada é gravado
// nem alterado na agenda antes de a equipe confirmar: o pedido fica
// guardado por 15 minutos em whatsapp_comandos_pendentes (SQL
// whatsapp_comando_audio.sql) e a resposta chega com botões Sim/Não
// (ou a equipe responde "sim"/"não" escrevendo). Nome ambíguo ou
// inexistente: pergunta, nunca inventa. Cadastro de paciente novo e
// evolução por áudio seguem fora do áudio.
//
// A coluna "tipo" do pendente distingue a ação ("agendar_audio",
// "cancelar_audio", "remarcar_audio" — o check da coluna é alargado
// pelo SQL whatsapp_comando_audio_v2.sql). Em cancelar/remarcar, a
// sessão alvo vai em atendimento_id do pendente e, no remarcar,
// data_hora guarda o NOVO horário pedido (o atual é relido da sessão
// na confirmação). Cancelar nunca apaga a linha: só muda o status
// para "cancelado", como na tela da agenda.
//
// A interpretação é determinística (regras em português conferidas
// contra a lista real de pacientes), sem uma segunda chamada de IA:
// custo só da transcrição e nenhum risco de a IA "inventar" um nome,
// uma data ou um horário que não foi dito. A confirmação mostra
// paciente, data, hora e local por extenso antes de gravar.
// ---------------------------------------------------------------------------

const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
// Modelo de transcrição; trocável pelo segredo sem mexer no código.
// Padrão gpt-transcribe (US$ 0,0045/min na tabela de dez/2026).
const OPENAI_TRANSCRIBE_MODEL =
  Deno.env.get("OPENAI_TRANSCRIBE_MODEL") ?? "gpt-transcribe";

// Áudio de comando é curto; acima disso é engano ou abuso. O limite da
// OpenAI é 25 MB, mas aqui cortamos bem antes (10 MB).
const TAMANHO_MAXIMO_AUDIO_BYTES = 10 * 1024 * 1024;

function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const MESES_POR_NOME: Record<string, number> = {
  janeiro: 1,
  fevereiro: 2,
  marco: 3,
  abril: 4,
  maio: 5,
  junho: 6,
  julho: 7,
  agosto: 8,
  setembro: 9,
  outubro: 10,
  novembro: 11,
  dezembro: 12,
};

// 0 = domingo ... 6 = sábado (mesma convenção do Date em UTC abaixo).
const DIAS_SEMANA: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  terca: 2,
  quarta: 3,
  quinta: 4,
  sexta: 5,
  sabado: 6,
};

const NUMEROS_POR_EXTENSO: Record<string, number> = {
  uma: 1,
  um: 1,
  duas: 2,
  dois: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
};

/** Data de hoje em America/Sao_Paulo como { ano, mes, dia }. */
function hojeSaoPaulo(): { ano: number; mes: number; dia: number } {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date()).split("/");
  return {
    dia: Number(partes[0]),
    mes: Number(partes[1]),
    ano: Number(partes[2]),
  };
}

/**
 * Monta a data/hora no fuso da clínica (-03:00, sem horário de verão
 * desde 2019 — mesma convenção do comando de texto "agendar").
 * Retorna null se dia/mês não existirem (ex.: 31/02).
 */
function montarDataHora(
  ano: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number,
): Date | null {
  const dois = (n: number) => String(n).padStart(2, "0");
  const data = new Date(
    `${ano}-${dois(mes)}-${dois(dia)}T${dois(hora)}:${dois(minuto)}:00-03:00`,
  );
  if (Number.isNaN(data.getTime())) return null;
  // Confere se o calendário não "empurrou" para outro dia (31/02 -> 03/03).
  const confere = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(data).split("/");
  if (
    Number(confere[0]) !== dia || Number(confere[1]) !== mes ||
    Number(confere[2]) !== ano
  ) {
    return null;
  }
  return data;
}

interface DataInterpretada {
  ano: number;
  mes: number;
  dia: number;
  /** true quando a data veio de dia da semana ou "dia DD" (pode rolar). */
  rolavel: boolean;
}

/** Interpreta a data dita no áudio; null se nenhuma data foi dita. */
function interpretarData(textoNorm: string): DataInterpretada | null {
  const hoje = hojeSaoPaulo();

  // 05/01, 05/01/2027, 5-1
  const barra = textoNorm.match(
    /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/,
  );
  if (barra) {
    const dia = Number(barra[1]);
    const mes = Number(barra[2]);
    let ano = barra[3]
      ? (barra[3].length === 2 ? 2000 + Number(barra[3]) : Number(barra[3]))
      : hoje.ano;
    // Sem ano dito e a data já passou neste ano (ex.: em dezembro,
    // "05/01"): entende como o ano que vem. A confirmação mostra o ano.
    if (
      !barra[3] &&
      (mes < hoje.mes || (mes === hoje.mes && dia < hoje.dia))
    ) {
      ano += 1;
    }
    return { ano, mes, dia, rolavel: false };
  }

  // 5 de janeiro (de 2027)
  const porExtenso = textoNorm.match(
    /\b(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\s+de\s+(\d{4}))?\b/,
  );
  if (porExtenso) {
    const dia = Number(porExtenso[1]);
    const mes = MESES_POR_NOME[porExtenso[2]];
    let ano = porExtenso[3] ? Number(porExtenso[3]) : hoje.ano;
    if (
      !porExtenso[3] &&
      (mes < hoje.mes || (mes === hoje.mes && dia < hoje.dia))
    ) {
      ano += 1;
    }
    return { ano, mes, dia, rolavel: false };
  }

  if (/\bdepois de amanha\b/.test(textoNorm)) {
    const base = montarDataHora(hoje.ano, hoje.mes, hoje.dia, 12, 0);
    if (!base) return null;
    const alvo = new Date(base.getTime() + 2 * 24 * 60 * 60 * 1000);
    const p = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(alvo).split("/");
    return { dia: Number(p[0]), mes: Number(p[1]), ano: Number(p[2]), rolavel: false };
  }
  if (/\bamanha\b/.test(textoNorm)) {
    const base = montarDataHora(hoje.ano, hoje.mes, hoje.dia, 12, 0);
    if (!base) return null;
    const alvo = new Date(base.getTime() + 24 * 60 * 60 * 1000);
    const p = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(alvo).split("/");
    return { dia: Number(p[0]), mes: Number(p[1]), ano: Number(p[2]), rolavel: false };
  }
  if (/\bhoje\b/.test(textoNorm)) {
    return { ...hoje, rolavel: false };
  }

  // segunda, terça-feira, próxima sexta, sexta que vem...
  const semana = textoNorm.match(
    /\b(proxima\s+|proximo\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?(\s+que\s+vem)?\b/,
  );
  if (semana) {
    const alvoDiaSemana = DIAS_SEMANA[semana[2]];
    const base = montarDataHora(hoje.ano, hoje.mes, hoje.dia, 12, 0);
    if (!base) return null;
    // Dia da semana de hoje em São Paulo (0=domingo).
    const nomeHoje = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
    }).format(base);
    const hojeDiaSemana = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
      .indexOf(nomeHoje);
    let diferenca = (alvoDiaSemana - hojeDiaSemana + 7) % 7;
    // "próxima segunda" dito numa segunda = a da semana que vem.
    if (diferenca === 0 && (semana[1] || semana[3])) diferenca = 7;
    const alvo = new Date(base.getTime() + diferenca * 24 * 60 * 60 * 1000);
    const p = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(alvo).split("/");
    return { dia: Number(p[0]), mes: Number(p[1]), ano: Number(p[2]), rolavel: true };
  }

  // "dia 5" (sem mês): este mês se ainda não passou, senão o próximo.
  const diaSolto = textoNorm.match(/\bdia\s+(\d{1,2})\b/);
  if (diaSolto) {
    const dia = Number(diaSolto[1]);
    let { ano, mes } = hoje;
    if (dia < hoje.dia) {
      mes += 1;
      if (mes > 12) {
        mes = 1;
        ano += 1;
      }
    }
    return { ano, mes, dia, rolavel: true };
  }

  return null;
}

/** Interpreta a hora dita no áudio; null se nenhuma hora foi dita. */
function interpretarHora(
  textoNorm: string,
): { hora: number; minuto: number } | null {
  if (/\bmeio-?dia\b/.test(textoNorm)) return { hora: 12, minuto: 0 };
  if (/\bmeia-?noite\b/.test(textoNorm)) return { hora: 0, minuto: 0 };

  let hora: number | null = null;
  let minuto = 0;
  let periodoDito = false;

  // 14:30, 14h30, 14h, 14 horas
  const numerica = textoNorm.match(
    /\b(\d{1,2})(?::(\d{2})|h(\d{2})?\b|\s*horas?\b)/,
  );
  // às 14 (sem minutos nem "horas")
  const asNumero = textoNorm.match(/\bas\s+(\d{1,2})\b(?!\s*\/)/);
  // às duas, duas da tarde, sete e meia...
  const extenso = textoNorm.match(
    /\b(uma|um|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b(\s+e\s+(meia|quinze))?/,
  );

  if (numerica) {
    hora = Number(numerica[1]);
    minuto = Number(numerica[2] ?? numerica[3] ?? 0);
  } else if (asNumero) {
    hora = Number(asNumero[1]);
  } else if (extenso) {
    hora = NUMEROS_POR_EXTENSO[extenso[1]];
    if (extenso[3] === "meia") minuto = 30;
    if (extenso[3] === "quinze") minuto = 15;
  } else {
    return null;
  }

  if (/\bda\s+(tarde|noite)\b/.test(textoNorm)) {
    periodoDito = true;
    if (hora < 12) hora += 12;
  } else if (/\bda\s+(manha|madrugada)\b/.test(textoNorm)) {
    periodoDito = true;
  } else if (!periodoDito && hora >= 1 && hora <= 7) {
    // "às 2" sem dizer manhã/tarde: em horário de clínica, 1h-7h da
    // manhã não existe; entende como tarde/noite (13h-19h). A
    // confirmação mostra a hora por extenso antes de gravar.
    hora += 12;
  }

  if (hora > 23 || minuto > 59) return null;
  return { hora, minuto };
}

/** Local dito no áudio; null = usar a preferência do cadastro. */
function interpretarLocal(textoNorm: string): "clinica" | "domiciliar" | null {
  if (
    /\b(domiciliar|domicilio|em casa|na casa|a domicilio)\b/.test(textoNorm)
  ) {
    return "domiciliar";
  }
  if (/\b(clinica|no consultorio|consultorio)\b/.test(textoNorm)) {
    return "clinica";
  }
  return null;
}

type AcaoAudio = "agendar" | "cancelar" | "remarcar";

/**
 * Qual comando a equipe pediu no áudio. Sem verbo de cancelar nem de
 * remarcar, é agendar (comportamento da v1). "desmarcar" é cancelar e
 * vem testado antes: ele contém "marcar", mas não "remarcar".
 */
function interpretarAcaoAudio(textoNorm: string): AcaoAudio {
  if (/\b(cancelar|cancela|desmarcar|desmarca)\b/.test(textoNorm)) {
    return "cancelar";
  }
  if (
    /\b(remarcar|remarca|reagendar|reagenda|adiar|adia|antecipar|antecipa)\b/
      .test(textoNorm)
  ) {
    return "remarcar";
  }
  return "agendar";
}

interface InterpretacaoRemarcar {
  /** Data da sessão atual (antes do "para"); null se não foi dita. */
  origemData: DataInterpretada | null;
  /** Hora da sessão atual; null = procurar todas as sessões do dia. */
  origemHora: { hora: number; minuto: number } | null;
  /** Nova data dita (depois do "para"); null = manter a data atual. */
  destinoData: DataInterpretada | null;
  /** Nova hora dita (depois do "para"); null = manter a hora atual. */
  destinoHora: { hora: number; minuto: number } | null;
  /** true quando houve um "para ..." com alguma data ou hora nova. */
  destinoDito: boolean;
}

/**
 * Remarcar tem DUAS datas/horas no mesmo áudio: a da sessão atual e a
 * nova ("remarca a Maria de amanhã às 15 para sexta às 10"). A frase é
 * cortada no primeiro "para": interpreta cada metade com as mesmas
 * regras do agendar. Sem "para", não há destino — quem chama pede o
 * esclarecimento em vez de chutar.
 */
function interpretarRemarcar(textoNorm: string): InterpretacaoRemarcar {
  const corte = textoNorm.search(/\bpara\b/);
  if (corte < 0) {
    return {
      origemData: interpretarData(textoNorm),
      origemHora: interpretarHora(textoNorm),
      destinoData: null,
      destinoHora: null,
      destinoDito: false,
    };
  }
  const antes = textoNorm.slice(0, corte);
  const depois = textoNorm.slice(corte + "para".length);
  const destinoData = interpretarData(depois);
  const destinoHora = interpretarHora(depois);
  return {
    origemData: interpretarData(antes),
    origemHora: interpretarHora(antes),
    destinoData,
    destinoHora,
    destinoDito: destinoData !== null || destinoHora !== null,
  };
}

/** Data/hora por extenso, como no resumo do agendar (v1). */
function formatarQuandoExtenso(data: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(data);
}

const PALAVRAS_IGNORADAS_NOME = new Set([
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
]);

/**
 * Casa o nome dito no áudio com os pacientes cadastrados ativos.
 * Pontua por palavras do nome presentes na transcrição; empate no
 * topo = ambíguo (pergunta, não escolhe). Nenhum nome dito = vazio.
 */
/** Distância de edição entre duas palavras (para nome ouvido errado). */
function distanciaEdicao(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let anterior = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const atual = [i];
    for (let j = 1; j <= n; j++) {
      atual[j] = Math.min(
        anterior[j] + 1,
        atual[j - 1] + 1,
        anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    anterior = atual;
  }
  return anterior[n];
}

/** 1 = idênticas; 0 = nada a ver. */
function similaridadePalavra(a: string, b: string): number {
  const maior = Math.max(a.length, b.length);
  if (maior === 0) return 1;
  return 1 - distanciaEdicao(a, b) / maior;
}

function casarPaciente(
  textoNorm: string,
  pacientes: Registro[],
): { unico: Registro | null; ambiguos: Registro[]; sugerido?: boolean } {
  const palavrasDitas = new Set(textoNorm.split(/[^a-z0-9]+/).filter(Boolean));

  const pontuados = pacientes
    .map((paciente) => {
      const nomeNorm = normalizarTexto(comoTexto(paciente.nome_completo));
      const palavrasNome = nomeNorm
        .split(/[^a-z0-9]+/)
        .filter((p) => p && !PALAVRAS_IGNORADAS_NOME.has(p));
      const acertos = palavrasNome.filter((p) => palavrasDitas.has(p)).length;
      // Nome completo dito por inteiro vale mais que palavras soltas.
      const bonus = nomeNorm && textoNorm.includes(nomeNorm) ? 10 : 0;
      return { paciente, pontos: acertos + bonus };
    })
    .filter((item) => item.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos);

  if (pontuados.length > 0) {
    const topo = pontuados[0].pontos;
    const empatados = pontuados.filter((item) => item.pontos === topo);
    if (empatados.length === 1) {
      return { unico: empatados[0].paciente, ambiguos: [] };
    }
    return {
      unico: null,
      ambiguos: empatados.slice(0, 5).map((item) => item.paciente),
    };
  }

  // Busca tolerante (transcrição erra nome: "Giovanni Silvandrade" para
  // Geovani Silva Andrade). Compara cada palavra do nome com a melhor
  // palavra dita parecida E com as palavras ditas coladas (sobrenomes
  // ditos juntos). Só sugere com folga sobre o segundo colocado; a
  // confirmação Sim/Não continua obrigatória e o resumo avisa.
  const ditas = [...palavrasDitas];
  const ditasColadas = ditas.join("");
  const avaliados = pacientes
    .map((paciente) => {
      const nomeNorm = normalizarTexto(comoTexto(paciente.nome_completo));
      const palavrasNome = nomeNorm
        .split(/[^a-z0-9]+/)
        .filter((p) => p && !PALAVRAS_IGNORADAS_NOME.has(p));
      if (palavrasNome.length === 0) return { paciente, nota: 0 };
      let soma = 0;
      for (const palavra of palavrasNome) {
        let melhor = 0;
        for (const dita of ditas) {
          melhor = Math.max(melhor, similaridadePalavra(palavra, dita));
        }
        // Sobrenome colado ao anterior ("silvandrade" ~ silva+andrade).
        if (ditasColadas.includes(palavra)) melhor = Math.max(melhor, 0.9);
        soma += melhor;
      }
      return { paciente, nota: soma / palavrasNome.length };
    })
    .filter((item) => item.nota >= 0.72)
    .sort((a, b) => b.nota - a.nota);

  if (avaliados.length === 0) return { unico: null, ambiguos: [] };
  const melhorNota = avaliados[0].nota;
  const segundaNota = avaliados.length > 1 ? avaliados[1].nota : 0;
  if (melhorNota - segundaNota >= 0.08) {
    return { unico: avaliados[0].paciente, ambiguos: [], sugerido: true };
  }
  return {
    unico: null,
    ambiguos: avaliados.slice(0, 5).map((item) => item.paciente),
  };
}

/** Baixa o áudio da Meta e transcreve. Retorna null em qualquer falha. */
async function transcreverAudio(mediaId: string): Promise<string | null> {
  try {
    // 1) A Meta entrega uma URL temporária do arquivo.
    const metaResposta = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${mediaId}`,
      { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` } },
    );
    if (!metaResposta.ok) {
      console.error("Meta recusou localizar o áudio.", {
        status: metaResposta.status,
      });
      return null;
    }
    const meta = comoRegistro(await metaResposta.json().catch(() => null));
    const url = meta ? comoTexto(meta.url) : "";
    const mime = meta ? comoTexto(meta.mime_type) : "";
    const tamanho = meta && typeof meta.file_size === "number"
      ? meta.file_size
      : 0;
    if (!url) return null;
    if (tamanho > TAMANHO_MAXIMO_AUDIO_BYTES) {
      console.warn("Áudio da equipe acima do tamanho máximo; ignorado.");
      return null;
    }

    // 2) Baixa o arquivo (a URL da Meta também exige o token).
    const arquivoResposta = await fetch(url, {
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
    });
    if (!arquivoResposta.ok) {
      console.error("Falha ao baixar o áudio da Meta.", {
        status: arquivoResposta.status,
      });
      return null;
    }
    const blob = await arquivoResposta.blob();
    if (blob.size > TAMANHO_MAXIMO_AUDIO_BYTES) return null;

    // 3) Transcreve. O WhatsApp grava em ogg/opus; a extensão no nome
    // do arquivo é o que a OpenAI usa para reconhecer o formato.
    const extensao = mime.includes("mp4") || mime.includes("m4a")
      ? "m4a"
      : mime.includes("mpeg") || mime.includes("mp3")
      ? "mp3"
      : "ogg";
    const formulario = new FormData();
    formulario.append(
      "file",
      new File([blob], `comando.${extensao}`, {
        type: mime || "audio/ogg",
      }),
    );
    formulario.append("model", OPENAI_TRANSCRIBE_MODEL);
    formulario.append("language", "pt");
    formulario.append(
      "prompt",
      "Comando de agendamento de fisioterapia em português brasileiro: " +
        "nome do paciente, data ou dia da semana, horário e local " +
        "(clínica ou domicílio).",
    );

    const transcricaoResposta = await fetch(
      "https://api.openai.com/v1/audio/transcriptions",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
        body: formulario,
      },
    );
    if (!transcricaoResposta.ok) {
      // Registra status + código/mensagem do erro da OpenAI (o corpo de
      // erro não contém chave nem transcrição) para diagnóstico.
      const erroCorpo = comoRegistro(
        await transcricaoResposta.json().catch(() => null),
      );
      const erroDetalhe = erroCorpo ? comoRegistro(erroCorpo.error) : null;
      console.error("OpenAI recusou a transcrição do áudio.", {
        status: transcricaoResposta.status,
        codigo: erroDetalhe ? comoTexto(erroDetalhe.code) : "",
        tipo: erroDetalhe ? comoTexto(erroDetalhe.type) : "",
        mensagem: erroDetalhe ? comoTexto(erroDetalhe.message) : "",
      });
      return null;
    }
    const resultado = comoRegistro(
      await transcricaoResposta.json().catch(() => null),
    );
    const texto = resultado ? comoTexto(resultado.text).trim() : "";
    return texto || null;
  } catch {
    console.error("Falha de rede ao transcrever o áudio da equipe.");
    return null;
  }
}

/**
 * Envia a pergunta de confirmação com botões Sim/Não. Se a Meta
 * recusar os botões, cai para texto pedindo "sim" ou "não" escrito
 * (o processarMensagem reconhece os dois caminhos).
 */
async function enviarConfirmacaoAudio(
  destinatario: string,
  pendenteId: string,
  resumo: string,
  tituloSim = "Sim, agendar",
  instrucaoSim = "agendar",
): Promise<void> {
  const para = somenteDigitos(destinatario);
  if (WHATSAPP_TOKEN && PHONE_NUMBER_ID && para) {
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
            type: "interactive",
            interactive: {
              type: "button",
              body: { text: resumo },
              action: {
                buttons: [
                  {
                    type: "reply",
                    reply: {
                      id: `audio_confirmar:${pendenteId}`,
                      title: tituloSim,
                    },
                  },
                  {
                    type: "reply",
                    reply: {
                      id: `audio_cancelar:${pendenteId}`,
                      title: "Não",
                    },
                  },
                ],
              },
            },
          }),
        },
      );
      if (resposta.ok) return;
      console.error("Meta recusou os botões de confirmação do áudio.", {
        status: resposta.status,
      });
    } catch {
      console.error("Falha de rede nos botões de confirmação do áudio.");
    }
  }
  await enviarTextoWhatsApp(
    destinatario,
    `${resumo}\n\nResponda SIM para ${instrucaoSim} ou NÃO para descartar.`,
  );
}

/** Conflito de agenda na janela da sessão (mesma regra do texto). */
async function horarioOcupado(
  dataHora: Date,
  ignorarAtendimentoId?: string,
): Promise<boolean> {
  const inicioJanela = new Date(dataHora.getTime() - 49 * 60 * 1000)
    .toISOString();
  const fimJanela = new Date(dataHora.getTime() + 50 * 60 * 1000)
    .toISOString();
  let consulta = getSupabase()
    .from("atendimentos")
    .select("id")
    .gte("data_hora", inicioJanela)
    .lt("data_hora", fimJanela)
    .neq("status", "cancelado")
    .neq("status", "faltou");
  // No remarcar, a própria sessão não conta como conflito consigo.
  if (ignorarAtendimentoId) {
    consulta = consulta.neq("id", ignorarAtendimentoId);
  }
  const { data: conflitos, error } = await consulta.limit(1);
  if (error) {
    console.error("Falha ao conferir conflito de agenda (áudio).", {
      codigo: error.code ?? "desconhecido",
    });
    throw new Error("falha_conflito_agenda_audio");
  }
  return (conflitos ?? []).length > 0;
}

const EXEMPLO_AUDIO =
  'Exemplo: "agendar Maria Silva amanhã às 14h na clínica".';

const EXEMPLO_AUDIO_V2 =
  'Exemplos: "cancelar Maria Silva amanhã às 14h" ou "remarcar ' +
  'Maria Silva de amanhã às 14h para sexta às 10h".';

/**
 * Sessões do paciente (nunca as já canceladas) na data dita; com hora
 * dita, só a sessão daquele horário exato. Ordenadas pelo horário.
 */
async function buscarSessoesPaciente(
  pacienteId: string,
  data: DataInterpretada,
  hora: { hora: number; minuto: number } | null,
): Promise<Registro[]> {
  let consulta = getSupabase()
    .from("atendimentos")
    .select("id, data_hora, tipo_atendimento, status")
    .eq("paciente_id", pacienteId)
    .neq("status", "cancelado")
    .order("data_hora", { ascending: true })
    .limit(10);

  if (hora) {
    const alvo = montarDataHora(data.ano, data.mes, data.dia, hora.hora, hora.minuto);
    if (!alvo) return [];
    consulta = consulta.eq("data_hora", alvo.toISOString());
  } else {
    const inicio = montarDataHora(data.ano, data.mes, data.dia, 0, 0);
    if (!inicio) return [];
    const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
    consulta = consulta
      .gte("data_hora", inicio.toISOString())
      .lt("data_hora", fim.toISOString());
  }

  const { data: linhas, error } = await consulta;
  if (error) {
    console.error("Falha ao buscar sessões do paciente (áudio).", {
      codigo: error.code ?? "desconhecido",
      mensagem: error.message ?? "desconhecida",
    });
    throw new Error("falha_buscar_sessoes_audio");
  }
  return (linhas ?? [])
    .map((item: unknown) => comoRegistro(item))
    .filter((item: Registro | null): item is Registro => item !== null);
}

/**
 * Guarda o pendente de cancelar/remarcar (um por número, como no
 * agendar: o pedido novo substitui o anterior). Retorna o id do
 * pendente, ou null se o banco recusou — no cancelar/remarcar isso
 * quase sempre significa que o SQL whatsapp_comando_audio_v2 ainda
 * não foi rodado (o check da coluna tipo só aceita "agendar_audio"
 * antes dele).
 */
async function guardarPendenteAudio(
  remetente: string,
  campos: {
    tipo: string;
    pacienteId: string;
    atendimentoId: string;
    dataHoraIso: string;
    tipoAtendimento: string;
  },
): Promise<string | null> {
  const supabase = getSupabase();
  await supabase
    .from("whatsapp_comandos_pendentes")
    .update({ status: "cancelado", resolvido_em: new Date().toISOString() })
    .eq("telefone", somenteDigitos(remetente))
    .eq("status", "pendente");

  const { data: pendenteBruto, error: erroPendente } = await supabase
    .from("whatsapp_comandos_pendentes")
    .insert({
      telefone: somenteDigitos(remetente),
      tipo: campos.tipo,
      paciente_id: campos.pacienteId,
      atendimento_id: campos.atendimentoId,
      data_hora: campos.dataHoraIso,
      tipo_atendimento: campos.tipoAtendimento,
    })
    .select("id")
    .single();

  if (erroPendente || !pendenteBruto) {
    console.error("Falha ao guardar o pendente de cancelar/remarcar.", {
      codigo: erroPendente?.code ?? "desconhecido",
      mensagem: erroPendente?.message ?? "desconhecida",
    });
    return null;
  }
  const pendente = comoRegistro(pendenteBruto);
  return pendente ? comoTexto(pendente.id) : null;
}

/**
 * Cancelar/remarcar por áudio: localiza a sessão dita, mostra o
 * resumo e pede Sim/Não. Sessão nenhuma ou mais de uma no dia/hora:
 * pergunta (listando as encontradas), sem alterar nada.
 */
async function processarCancelarRemarcarAudio(params: {
  remetente: string;
  entendi: string;
  textoNorm: string;
  acao: "cancelar" | "remarcar";
  paciente: Registro | null;
  sugerido: boolean;
}): Promise<void> {
  const { remetente, entendi, textoNorm, acao, paciente, sugerido } = params;
  const verbo = acao === "cancelar" ? "cancelo" : "remarco";
  const nomePaciente = paciente ? comoTexto(paciente.nome_completo) : "";

  if (!paciente) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nNão ${verbo} nada: faltou o nome de um paciente ` +
        `já cadastrado. Mande outro áudio completando.\n${EXEMPLO_AUDIO_V2}`,
    );
    return;
  }

  // Data/hora da sessão atual e, no remarcar, o destino.
  let dataOrigem: DataInterpretada | null;
  let horaOrigem: { hora: number; minuto: number } | null;
  let novaDataHora: Date | null = null;

  if (acao === "cancelar") {
    dataOrigem = interpretarData(textoNorm);
    horaOrigem = interpretarHora(textoNorm);
  } else {
    const partes = interpretarRemarcar(textoNorm);
    dataOrigem = partes.origemData;
    horaOrigem = partes.origemHora;

    if (!partes.destinoDito) {
      await enviarTextoWhatsApp(
        remetente,
        `${entendi}\n\nPara remarcar, preciso da nova data e do novo ` +
          "horário no mesmo áudio (\"... para sexta às 10h\"). Não " +
          `alterei nada.\n${EXEMPLO_AUDIO_V2}`,
      );
      return;
    }
    const dataDestino = partes.destinoData ?? partes.origemData;
    const horaDestino = partes.destinoHora ?? partes.origemHora;
    if (!dataDestino || !horaDestino) {
      await enviarTextoWhatsApp(
        remetente,
        `${entendi}\n\nNão entendi a nova data/hora completa do ` +
          "remarcar. Não alterei nada.\n" + EXEMPLO_AUDIO_V2,
      );
      return;
    }
    novaDataHora = montarDataHora(
      dataDestino.ano,
      dataDestino.mes,
      dataDestino.dia,
      horaDestino.hora,
      horaDestino.minuto,
    );
    if (!novaDataHora) {
      await enviarTextoWhatsApp(
        remetente,
        `${entendi}\n\nA nova data não existe no calendário. ` +
          `Confira o dia e mande outro áudio.\n${EXEMPLO_AUDIO_V2}`,
      );
      return;
    }
    // Mesmo truque do agendar: dia da semana/"dia DD" com a hora já
    // passada vale para a próxima ocorrência.
    if (novaDataHora.getTime() <= Date.now() && dataDestino.rolavel) {
      const ehDiaSemana = /\b(domingo|segunda|terca|quarta|quinta|sexta|sabado)\b/
        .test(textoNorm);
      if (ehDiaSemana) {
        novaDataHora = new Date(novaDataHora.getTime() + 7 * 24 * 60 * 60 * 1000);
      } else {
        const mesSeguinte = dataDestino.mes === 12 ? 1 : dataDestino.mes + 1;
        const anoSeguinte = dataDestino.mes === 12
          ? dataDestino.ano + 1
          : dataDestino.ano;
        novaDataHora = montarDataHora(
          anoSeguinte,
          mesSeguinte,
          dataDestino.dia,
          horaDestino.hora,
          horaDestino.minuto,
        ) ?? novaDataHora;
      }
    }
    if (novaDataHora.getTime() <= Date.now()) {
      await enviarTextoWhatsApp(
        remetente,
        `${entendi}\n\nO novo horário já passou, então não remarquei ` +
          "nada. Mande outro áudio com um horário futuro.",
      );
      return;
    }
  }

  if (!dataOrigem) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nNão ${verbo} nada: faltou a data da sessão ` +
        `(hoje, amanhã, dia da semana ou DD/MM).\n${EXEMPLO_AUDIO_V2}`,
    );
    return;
  }

  const sessoes = await buscarSessoesPaciente(
    comoTexto(paciente.id),
    dataOrigem,
    horaOrigem,
  );
  const quandoDito = formatarDataHoraBR(
    (montarDataHora(
      dataOrigem.ano,
      dataOrigem.mes,
      dataOrigem.dia,
      horaOrigem?.hora ?? 0,
      horaOrigem?.minuto ?? 0,
    ) ?? new Date()).toISOString(),
  );

  if (sessoes.length === 0) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nNão encontrei sessão de ${nomePaciente} em ` +
        `${quandoDito}${horaOrigem ? "" : " (em nenhum horário do dia)"}. ` +
        "Não alterei nada. Confira a data/hora e mande outro áudio.",
    );
    return;
  }
  if (sessoes.length > 1) {
    const lista = sessoes
      .map((s) =>
        `• ${formatarDataHoraBR(comoTexto(s.data_hora))} ` +
        `(${comoTexto(s.tipo_atendimento) === "domiciliar" ? "domicílio" : "clínica"})`
      )
      .join("\n");
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\n${nomePaciente} tem mais de uma sessão nesse dia:\n` +
        `${lista}\n\nMande outro áudio dizendo o horário exato da ` +
        "sessão. Não alterei nada.",
    );
    return;
  }

  const sessao = sessoes[0];
  const sessaoId = comoTexto(sessao.id);
  const sessaoQuando = new Date(comoTexto(sessao.data_hora));
  const localSessao = comoTexto(sessao.tipo_atendimento) === "domiciliar"
    ? "domiciliar"
    : "clinica";
  const localRotulo = localSessao === "domiciliar" ? "domicílio" : "clínica";
  const avisoNome = sugerido
    ? "\n⚠️ O nome que ouvi não bateu exatamente com o cadastro — " +
      "confira se é este paciente mesmo antes de confirmar.\n"
    : "\n";

  if (acao === "remarcar" && novaDataHora) {
    if (novaDataHora.getTime() === sessaoQuando.getTime()) {
      await enviarTextoWhatsApp(
        remetente,
        `${entendi}\n\nO novo horário é o mesmo da sessão atual ` +
          `(${formatarDataHoraBR(sessaoQuando.toISOString())}). ` +
          "Não alterei nada; mande outro áudio com outro horário.",
      );
      return;
    }
    if (await horarioOcupado(novaDataHora, sessaoId)) {
      await enviarTextoWhatsApp(
        remetente,
        `${entendi}\n\nHorário ocupado em ` +
          `${formatarDataHoraBR(novaDataHora.toISOString())}. ` +
          "Não remarquei nada; mande outro áudio com outro horário.",
      );
      return;
    }
  }

  const pendenteId = await guardarPendenteAudio(remetente, {
    tipo: acao === "cancelar" ? "cancelar_audio" : "remarcar_audio",
    pacienteId: comoTexto(paciente.id),
    atendimentoId: sessaoId,
    dataHoraIso: acao === "cancelar"
      ? sessaoQuando.toISOString()
      : (novaDataHora as Date).toISOString(),
    tipoAtendimento: localSessao,
  });
  if (!pendenteId) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nEntendi o pedido, mas não consegui guardar a ` +
        "confirmação. Se o SQL whatsapp_comando_audio_v2 ainda não " +
        "foi rodado no Supabase, é isso que falta. Não alterei nada.",
    );
    return;
  }

  const resumo = acao === "cancelar"
    ? `${entendi}\n\nCancelar a sessão de ${nomePaciente}\n` +
      `Quando: ${formatarQuandoExtenso(sessaoQuando)}\n` +
      `Local: ${localRotulo}\n` +
      avisoNome +
      "\nConfirma? (vale por 15 minutos)"
    : `${entendi}\n\nRemarcar a sessão de ${nomePaciente}\n` +
      `De: ${formatarQuandoExtenso(sessaoQuando)}\n` +
      `Para: ${formatarQuandoExtenso(novaDataHora as Date)}\n` +
      `Local: ${localRotulo}\n` +
      avisoNome +
      "\nConfirma? (vale por 15 minutos)";

  await enviarConfirmacaoAudio(
    remetente,
    pendenteId,
    resumo,
    acao === "cancelar" ? "Sim, cancelar" : "Sim, remarcar",
    "confirmar",
  );
}

/** Áudio da equipe: transcreve, interpreta e pede confirmação. */
async function processarAudioEquipe(
  remetente: string,
  mensagem: Registro,
): Promise<void> {
  const audio = comoRegistro(mensagem.audio);
  const mediaId = audio ? comoTexto(audio.id) : "";
  if (!mediaId) return;

  if (!OPENAI_API_KEY) {
    await enviarTextoWhatsApp(
      remetente,
      "Recebi seu áudio, mas o comando por áudio ainda não está " +
        "configurado: falta criar o segredo OPENAI_API_KEY nos " +
        "Secrets da Edge Function whatsapp-webhook no Supabase " +
        "(a chave vem da conta da OpenAI e nunca vai pelo chat). " +
        "Enquanto isso, use o comando escrito: agendar Nome dia " +
        "DD/MM hora HH:MM.",
    );
    return;
  }
  if (!WHATSAPP_TOKEN) {
    await enviarTextoWhatsApp(
      remetente,
      "Recebi seu áudio, mas não consigo baixar o arquivo agora " +
        "(token do WhatsApp não configurado). Tente o comando escrito.",
    );
    return;
  }

  const transcricao = await transcreverAudio(mediaId);
  if (!transcricao) {
    await enviarTextoWhatsApp(
      remetente,
      "Não consegui transcrever esse áudio. Tente de novo, falando " +
        `perto do celular, ou use o comando escrito.\n${EXEMPLO_AUDIO}`,
    );
    return;
  }

  const textoNorm = normalizarTexto(transcricao);
  const entendi = `Entendi: "${transcricao}"`;

  // v1 só agenda. Outros pedidos são recusados sem executar nada.
  if (/\b(cadastrar|cadastro|paciente novo|nova paciente)\b/.test(textoNorm)) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nPor áudio, por enquanto, eu só agendo paciente ` +
        "já cadastrado. Cadastro de paciente novo por áudio fica " +
        "para a próxima versão; use a tela de Pacientes ou o " +
        "comando escrito cadastrar.",
    );
    return;
  }
  if (/\b(evolucao|evoluir)\b/.test(textoNorm)) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nEvolução por áudio fica para a próxima versão. ` +
        "Por enquanto, registre pela tela do paciente.",
    );
    return;
  }
  const supabase = getSupabase();
  const { data: pacientesBrutos, error: erroPacientes } = await supabase
    .from("pacientes")
    .select("id, nome_completo, telefone, tipo_atendimento, valor_sessao, fisioterapeuta_id")
    .eq("ativo", true)
    .limit(1000);
  if (erroPacientes) {
    console.error("Falha ao listar pacientes para o áudio.", {
      codigo: erroPacientes.code ?? "desconhecido",
    });
    throw new Error("falha_pacientes_audio");
  }
  const pacientes = (pacientesBrutos ?? [])
    .map((item: unknown) => comoRegistro(item))
    .filter((item: Registro | null): item is Registro => item !== null);

  const { unico: paciente, ambiguos, sugerido } = casarPaciente(
    textoNorm,
    pacientes,
  );
  const data = interpretarData(textoNorm);
  const hora = interpretarHora(textoNorm);

  if (ambiguos.length > 0) {
    const nomes = ambiguos
      .map((p) => `• ${comoTexto(p.nome_completo)}`)
      .join("\n");
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nEncontrei mais de um paciente com esse nome:\n` +
        `${nomes}\n\nMande outro áudio com o nome mais completo. ` +
        "Não alterei nada.",
    );
    return;
  }

  // v2: cancelar e remarcar sessão existente saem daqui; o agendar
  // (v1) segue no fluxo abaixo, sem nenhuma mudança de comportamento.
  const acaoAudio = interpretarAcaoAudio(textoNorm);
  if (acaoAudio !== "agendar") {
    await processarCancelarRemarcarAudio({
      remetente,
      entendi,
      textoNorm,
      acao: acaoAudio,
      paciente,
      sugerido: sugerido === true,
    });
    return;
  }

  const faltando: string[] = [];
  if (!paciente) faltando.push("o nome de um paciente já cadastrado");
  if (!data) faltando.push("a data (hoje, amanhã, dia da semana ou DD/MM)");
  if (!hora) faltando.push("o horário (ex.: às 14h)");
  if (faltando.length > 0 || !paciente || !data || !hora) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nNão agendei nada: faltou ${faltando.join(", ")}. ` +
        `Mande outro áudio completando.\n${EXEMPLO_AUDIO}`,
    );
    return;
  }

  let dataHora = montarDataHora(data.ano, data.mes, data.dia, hora.hora, hora.minuto);
  if (!dataHora) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nEssa data não existe no calendário. ` +
        `Mande outro áudio conferindo o dia.\n${EXEMPLO_AUDIO}`,
    );
    return;
  }
  // Dia da semana / "dia DD" de hoje com a hora já passada: entende a
  // próxima ocorrência (semana/mês que vem). A confirmação mostra.
  if (dataHora.getTime() <= Date.now() && data.rolavel) {
    const ehDiaSemana = /\b(domingo|segunda|terca|quarta|quinta|sexta|sabado)\b/
      .test(textoNorm);
    const salto = ehDiaSemana ? 7 * 24 * 60 * 60 * 1000 : null;
    if (salto) {
      dataHora = new Date(dataHora.getTime() + salto);
    } else {
      const mesSeguinte = data.mes === 12 ? 1 : data.mes + 1;
      const anoSeguinte = data.mes === 12 ? data.ano + 1 : data.ano;
      dataHora = montarDataHora(anoSeguinte, mesSeguinte, data.dia, hora.hora, hora.minuto) ??
        dataHora;
    }
  }
  if (dataHora.getTime() <= Date.now()) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nEsse horário já passou, então não agendei nada. ` +
        "Mande outro áudio com um horário futuro.",
    );
    return;
  }

  const local = interpretarLocal(textoNorm) ??
    (comoTexto(paciente.tipo_atendimento) === "domiciliar"
      ? "domiciliar"
      : "clinica");

  if (await horarioOcupado(dataHora)) {
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nHorário ocupado em ${formatarDataHoraBR(dataHora.toISOString())}. ` +
        "Não agendei nada; mande outro áudio com outro horário.",
    );
    return;
  }

  // Um pendente por número: o áudio novo substitui o anterior.
  await supabase
    .from("whatsapp_comandos_pendentes")
    .update({ status: "cancelado", resolvido_em: new Date().toISOString() })
    .eq("telefone", somenteDigitos(remetente))
    .eq("status", "pendente");

  const { data: pendenteBruto, error: erroPendente } = await supabase
    .from("whatsapp_comandos_pendentes")
    .insert({
      telefone: somenteDigitos(remetente),
      tipo: "agendar_audio",
      paciente_id: comoTexto(paciente.id),
      data_hora: dataHora.toISOString(),
      tipo_atendimento: local,
    })
    .select("id")
    .single();

  if (erroPendente || !pendenteBruto) {
    console.error("Falha ao guardar o comando de áudio pendente.", {
      codigo: erroPendente?.code ?? "desconhecido",
    });
    await enviarTextoWhatsApp(
      remetente,
      `${entendi}\n\nEntendi o pedido, mas não consegui guardar a ` +
        "confirmação. Se o SQL whatsapp_comando_audio ainda não foi " +
        "rodado no Supabase, é isso que falta. Não agendei nada.",
    );
    return;
  }

  const pendente = comoRegistro(pendenteBruto);
  const pendenteId = pendente ? comoTexto(pendente.id) : "";
  const quando = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dataHora);
  const resumo =
    `${entendi}\n\nAgendar sessão para ` +
    `${comoTexto(paciente.nome_completo)}\n` +
    `Quando: ${quando}\n` +
    `Local: ${local === "domiciliar" ? "domicílio" : "clínica"}\n` +
    (sugerido
      ? "\n⚠️ O nome que ouvi não bateu exatamente com o cadastro — " +
        "confira se é este paciente mesmo antes de confirmar.\n"
      : "\n") +
    "\nConfirma? (vale por 15 minutos)";

  await enviarConfirmacaoAudio(remetente, pendenteId, resumo);
}

/**
 * Sim/Não da confirmação do áudio (botão ou escrito). Só o número da
 * equipe que pediu pode confirmar o próprio pendente.
 */
async function processarConfirmacaoAudio(
  remetente: string,
  pendenteId: string | null,
  confirmado: boolean,
): Promise<void> {
  const supabase = getSupabase();

  let consulta = supabase
    .from("whatsapp_comandos_pendentes")
    .select("id, telefone, tipo, paciente_id, atendimento_id, data_hora, tipo_atendimento, status, expira_em")
    .eq("status", "pendente")
    .order("criado_em", { ascending: false })
    .limit(1);
  if (pendenteId) consulta = consulta.eq("id", pendenteId);

  const { data: pendentes, error: erroBusca } = await consulta;
  if (erroBusca) {
    console.error("Falha ao buscar o comando de áudio pendente.", {
      codigo: erroBusca.code ?? "desconhecido",
    });
    await enviarTextoWhatsApp(
      remetente,
      "Não consegui conferir a confirmação agora. Se o SQL " +
        "whatsapp_comando_audio ainda não foi rodado no Supabase, " +
        "é isso que falta. Não agendei nada.",
    );
    return;
  }

  const pendente = (pendentes ?? [])
    .map((item: unknown) => comoRegistro(item))
    .find((item: Registro | null) =>
      item !== null &&
      telefonesEquivalentes(remetente, comoTexto(item.telefone))
    ) ?? null;

  if (!pendente) {
    await enviarTextoWhatsApp(
      remetente,
      "Não encontrei nenhum comando por áudio aguardando " +
        "confirmação neste número (pode ter expirado). " +
        `Mande o áudio de novo.\n${EXEMPLO_AUDIO}`,
    );
    return;
  }

  const id = comoTexto(pendente.id);
  const tipoPendente = comoTexto(pendente.tipo) || "agendar_audio";
  const ehAgendar = tipoPendente === "agendar_audio";
  const expiraEm = new Date(comoTexto(pendente.expira_em)).getTime();
  if (!Number.isNaN(expiraEm) && expiraEm < Date.now()) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "cancelado", resolvido_em: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "pendente");
    await enviarTextoWhatsApp(
      remetente,
      "Esse pedido por áudio expirou (passaram 15 minutos) e eu " +
        `${ehAgendar ? "não agendei nada" : "não alterei nada"}. ` +
        `Mande o áudio de novo.\n${EXEMPLO_AUDIO}`,
    );
    return;
  }

  if (!confirmado) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "cancelado", resolvido_em: new Date().toISOString() })
      .eq("id", id)
      .eq("status", "pendente");
    await enviarTextoWhatsApp(
      remetente,
      ehAgendar
        ? "Combinado, descartei o pedido. Não agendei nada."
        : "Combinado, descartei o pedido. Não alterei nada na agenda.",
    );
    return;
  }

  // Reserva o pendente de forma atômica: toque duplo no Sim não
  // agenda duas vezes (o segundo encontra status já confirmado).
  const { data: reservados, error: erroReserva } = await supabase
    .from("whatsapp_comandos_pendentes")
    .update({ status: "confirmado", resolvido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "pendente")
    .select("id");
  if (erroReserva || (reservados ?? []).length === 0) {
    await enviarTextoWhatsApp(
      remetente,
      ehAgendar
        ? "Esse pedido já foi resolvido; não agendei de novo."
        : "Esse pedido já foi resolvido; não alterei nada de novo.",
    );
    return;
  }

  // v2: cancelar/remarcar mexem numa sessão que já existe.
  if (!ehAgendar) {
    await concluirCancelarRemarcarAudio(remetente, pendente, tipoPendente);
    return;
  }

  const dataHora = new Date(comoTexto(pendente.data_hora));
  const pacienteId = comoTexto(pendente.paciente_id);

  // O horário pode ter sido ocupado entre o áudio e o Sim.
  if (await horarioOcupado(dataHora)) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "cancelado" })
      .eq("id", id);
    await enviarTextoWhatsApp(
      remetente,
      `Horário ocupado em ${formatarDataHoraBR(dataHora.toISOString())} ` +
        "(alguém agendou nesse meio-tempo). Não agendei; mande " +
        "outro áudio com outro horário.",
    );
    return;
  }

  const { data: pacienteBruto } = await supabase
    .from("pacientes")
    .select("id, nome_completo, telefone, valor_sessao")
    .eq("id", pacienteId)
    .maybeSingle();
  const paciente = comoRegistro(pacienteBruto);
  if (!paciente) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "cancelado" })
      .eq("id", id);
    await enviarTextoWhatsApp(
      remetente,
      "Esse paciente não está mais no cadastro; não agendei nada.",
    );
    return;
  }

  // Mesmas convenções do comando escrito "agendar": status
  // "realizado" (a tela deriva "Agendado" pela data futura) e valor
  // da sessão do cadastro. O insert usa só as colunas que a tabela
  // atendimentos tem (sem fisioterapeuta_id); duração e pagamento
  // ficam com os padrões do banco.
  const { data: atendimentoBruto, error: erroInsert } = await supabase
    .from("atendimentos")
    .insert({
      paciente_id: pacienteId,
      data_hora: dataHora.toISOString(),
      tipo_atendimento: comoTexto(pendente.tipo_atendimento) || "clinica",
      status: "realizado",
      valor: Number(paciente.valor_sessao ?? 0),
      observacoes: "Agendado por comando de áudio no WhatsApp",
    })
    .select("id")
    .single();

  if (erroInsert || !atendimentoBruto) {
    console.error("Falha ao agendar após confirmação do áudio.", {
      codigo: erroInsert?.code ?? "desconhecido",
      mensagem: erroInsert?.message ?? "desconhecida",
    });
    // Devolve o pendente para a equipe poder tocar Sim de novo.
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "pendente", resolvido_em: null })
      .eq("id", id);
    await enviarTextoWhatsApp(
      remetente,
      "Não consegui gravar na agenda agora. Toque Sim de novo em " +
        "instantes ou use o comando escrito.",
    );
    return;
  }

  const atendimento = comoRegistro(atendimentoBruto);
  if (atendimento) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ atendimento_id: comoTexto(atendimento.id) })
      .eq("id", id);
  }

  await enviarTextoWhatsApp(
    remetente,
    `Agendado: ${comoTexto(paciente.nome_completo)} em ` +
      `${formatarDataHoraBR(dataHora.toISOString())} ` +
      `(${comoTexto(pendente.tipo_atendimento) === "domiciliar" ? "domicílio" : "clínica"}).`,
  );
}

/**
 * Conclusão do Sim num pendente de cancelar/remarcar: relê a sessão
 * alvo (ela pode ter mudado desde o áudio) e aplica a alteração.
 * Cancelar só muda o status para "cancelado" — a linha fica na
 * tabela, como na tela da agenda. Remarcar muda data_hora da mesma
 * linha, depois de conferir conflito sem contar a própria sessão.
 * Em erro de gravação, o pendente volta a "pendente" para a equipe
 * poder tocar Sim de novo, como no agendar.
 */
async function concluirCancelarRemarcarAudio(
  remetente: string,
  pendente: Registro,
  tipoPendente: string,
): Promise<void> {
  const supabase = getSupabase();
  const id = comoTexto(pendente.id);
  const atendimentoId = comoTexto(pendente.atendimento_id);

  const { data: pacienteBruto } = await supabase
    .from("pacientes")
    .select("id, nome_completo")
    .eq("id", comoTexto(pendente.paciente_id))
    .maybeSingle();
  const paciente = comoRegistro(pacienteBruto);
  const nomePaciente = paciente
    ? comoTexto(paciente.nome_completo)
    : "o paciente";

  const { data: atendimentoBruto } = await supabase
    .from("atendimentos")
    .select("id, data_hora, tipo_atendimento, status")
    .eq("id", atendimentoId)
    .maybeSingle();
  const atendimento = comoRegistro(atendimentoBruto);

  if (!atendimento) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "cancelado" })
      .eq("id", id);
    await enviarTextoWhatsApp(
      remetente,
      "Essa sessão não está mais na agenda; não alterei nada.",
    );
    return;
  }

  const localRotulo = comoTexto(atendimento.tipo_atendimento) === "domiciliar"
    ? "domicílio"
    : "clínica";
  const quandoAtual = formatarDataHoraBR(comoTexto(atendimento.data_hora));

  if (tipoPendente === "cancelar_audio") {
    if (comoTexto(atendimento.status) === "cancelado") {
      await enviarTextoWhatsApp(
        remetente,
        `A sessão de ${nomePaciente} em ${quandoAtual} já estava ` +
          "cancelada; não alterei nada.",
      );
      return;
    }
    const { error: erroUpdate } = await supabase
      .from("atendimentos")
      .update({ status: "cancelado" })
      .eq("id", atendimentoId);
    if (erroUpdate) {
      console.error("Falha ao cancelar após confirmação do áudio.", {
        codigo: erroUpdate.code ?? "desconhecido",
        mensagem: erroUpdate.message ?? "desconhecida",
      });
      await supabase
        .from("whatsapp_comandos_pendentes")
        .update({ status: "pendente", resolvido_em: null })
        .eq("id", id);
      await enviarTextoWhatsApp(
        remetente,
        "Não consegui cancelar na agenda agora. Toque Sim de novo " +
          "em instantes ou use a tela da agenda.",
      );
      return;
    }
    await enviarTextoWhatsApp(
      remetente,
      `Cancelado: ${nomePaciente} em ${quandoAtual} (${localRotulo}).`,
    );
    return;
  }

  // remarcar_audio: data_hora do pendente é o NOVO horário.
  const novaDataHora = new Date(comoTexto(pendente.data_hora));
  if (await horarioOcupado(novaDataHora, atendimentoId)) {
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "cancelado" })
      .eq("id", id);
    await enviarTextoWhatsApp(
      remetente,
      `Horário ocupado em ${formatarDataHoraBR(novaDataHora.toISOString())} ` +
        "(alguém agendou nesse meio-tempo). Não remarquei; mande " +
        "outro áudio com outro horário.",
    );
    return;
  }
  const { error: erroUpdate } = await supabase
    .from("atendimentos")
    .update({ data_hora: novaDataHora.toISOString() })
    .eq("id", atendimentoId);
  if (erroUpdate) {
    console.error("Falha ao remarcar após confirmação do áudio.", {
      codigo: erroUpdate.code ?? "desconhecido",
      mensagem: erroUpdate.message ?? "desconhecida",
    });
    await supabase
      .from("whatsapp_comandos_pendentes")
      .update({ status: "pendente", resolvido_em: null })
      .eq("id", id);
    await enviarTextoWhatsApp(
      remetente,
      "Não consegui remarcar na agenda agora. Toque Sim de novo " +
        "em instantes ou use a tela da agenda.",
    );
    return;
  }
  await enviarTextoWhatsApp(
    remetente,
    `Remarcado: ${nomePaciente} de ${quandoAtual} para ` +
      `${formatarDataHoraBR(novaDataHora.toISOString())} (${localRotulo}).`,
  );
}

/** "sim"/"não" escritos pela equipe com um pendente aguardando. */
async function textoEhRespostaAudio(
  remetente: string,
  texto: string,
): Promise<boolean | null> {
  const limpo = normalizarTexto(texto).trim().replace(/[!.,]+$/g, "");
  const ehSim = ["sim", "pode", "confirma", "confirmar", "confirmado", "ok", "isso"]
    .includes(limpo);
  const ehNao = ["nao", "descartar", "descarta"].includes(limpo);
  if (!ehSim && !ehNao) return null;

  const { data, error } = await getSupabase()
    .from("whatsapp_comandos_pendentes")
    .select("id, telefone, expira_em")
    .eq("status", "pendente")
    .order("criado_em", { ascending: false })
    .limit(5);
  if (error) return null; // tabela ausente: segue o fluxo normal

  const temPendente = (data ?? [])
    .map((item: unknown) => comoRegistro(item))
    .some((item: Registro | null) =>
      item !== null &&
      telefonesEquivalentes(remetente, comoTexto(item.telefone)) &&
      new Date(comoTexto(item.expira_em)).getTime() >= Date.now()
    );
  return temPendente ? ehSim : null;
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
    // Botões Sim/Não do comando por áudio: só a equipe confirma.
    const botaoAudio = payloadBotao.trim().match(
      /^audio_(confirmar|cancelar):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i,
    );
    if (botaoAudio) {
      if (numeroEhDaEquipe(remetente)) {
        await processarConfirmacaoAudio(
          remetente,
          botaoAudio[2],
          botaoAudio[1].toLowerCase() === "confirmar",
        );
      }
      return;
    }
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

  // Áudio só vira comando vindo de número da equipe. Áudio de
  // paciente continua sem resposta automática, como antes.
  if (tipo === "audio") {
    if (numeroEhDaEquipe(remetente)) {
      await processarAudioEquipe(remetente, mensagem);
    }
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
    // "sim"/"não" escritos respondem à confirmação do áudio quando
    // há um pedido aguardando; sem pendente, segue o comando normal.
    const respostaAudio = await textoEhRespostaAudio(remetente, texto);
    if (respostaAudio !== null) {
      await processarConfirmacaoAudio(remetente, null, respostaAudio);
      return;
    }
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

import { createClient } from "npm:@supabase/supabase-js@2";

// Envio do lembrete de sessão na véspera (WhatsApp oficial, Fase 1).
//
// Como funciona, em linguagem simples:
// - Um relógio (cron) chama esta função todo dia por volta das 18h
//   de São Paulo, com a senha WHATSAPP_CRON_SECRET no cabeçalho
//   "x-cron-secret". Sem essa senha, ninguém dispara envio.
// - Ela procura as sessões de AMANHÃ ainda não respondidas e manda o
//   modelo aprovado "lembrete_sessao" (pt_BR), com botões
//   Confirmar / Remarcar / Cancelar. Cada botão carrega o código do
//   atendimento, para a resposta cair na sessão certa.
// - TRAVA DE TESTE: enquanto WHATSAPP_MODO_TESTE=true, só envia para
//   números listados em WHATSAPP_NUMEROS_TESTE. Todo o resto é pulado
//   e aparece no relatório como "pulado_teste". Para liberar paciente
//   real, troque para false (decisão do Geovani, depois do teste).
// - Um lembrete por atendimento (whatsapp_lembretes.atendimento_id é
//   único): rodar duas vezes não manda duas vezes. Se a Meta recusar,
//   fica "falhou" e a próxima rodada pode tentar de novo.
//
// Corpo opcional (JSON) para teste manual:
//   { "simular": true }          -> só lista quem receberia, não envia
//   { "atendimento_id": "<id>" } -> só aquela sessão (ignora a data,
//                                   mas NÃO ignora a trava de teste)
//
// Nenhum segredo fica no código: tudo vem dos Secrets da função.

const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const GRAPH_API_VERSION =
  Deno.env.get("WHATSAPP_GRAPH_API_VERSION") ?? "v21.0";
const CRON_SECRET = Deno.env.get("WHATSAPP_CRON_SECRET") ?? "";
const MODO_TESTE =
  (Deno.env.get("WHATSAPP_MODO_TESTE") ?? "true").trim().toLowerCase() !==
    "false";
const NUMEROS_TESTE = (Deno.env.get("WHATSAPP_NUMEROS_TESTE") ?? "")
  .split(",")
  .map((n: string) => n.trim())
  .filter(Boolean);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

type Registro = Record<string, unknown>;

function getSupabase() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("supabase_nao_configurado");
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function comoRegistro(valor: unknown): Registro | null {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor)
    ? valor as Registro
    : null;
}

function comoTexto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

/** Variantes BR (com/sem DDI 55, com/sem nono dígito) p/ comparar. */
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

function telefonesEquivalentes(a: string, b: string): boolean {
  const va = variantesTelefone(a);
  for (const v of variantesTelefone(b)) {
    if (va.has(v)) return true;
  }
  return false;
}

/** Telefone no formato que a Meta espera: 55 + DDD + número. */
function telefoneParaMeta(valor: string): string {
  const digitos = somenteDigitos(valor);
  if (digitos.startsWith("55") && digitos.length >= 12) return digitos;
  return `55${digitos}`;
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

/** Início e fim de amanhã no fuso de São Paulo, em ISO (UTC). */
function janelaAmanhaSaoPaulo(): { inicio: string; fim: string } {
  const agora = new Date();
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(agora);
  const pegar = (tipo: string) =>
    Number(partes.find((p) => p.type === tipo)?.value ?? "0");
  // Meia-noite de amanhã em São Paulo = 03:00 UTC (sem horário de verão).
  const inicio = new Date(
    Date.UTC(pegar("year"), pegar("month") - 1, pegar("day") + 1, 3, 0, 0),
  );
  const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
  return { inicio: inicio.toISOString(), fim: fim.toISOString() };
}

function formatarParte(iso: string, opcoes: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    ...opcoes,
  }).format(new Date(iso));
}

async function enviarTemplate(
  para: string,
  atendimentoId: string,
  nomePaciente: string,
  nomeFisio: string,
  dataTexto: string,
  horaTexto: string,
): Promise<{ wamid: string | null; erroMeta?: string }> {
  // Parâmetro de modelo não pode ir vazio nem com quebra de linha/tab:
  // a Meta recusa com 400 (132012/131008). Limpa e usa reserva.
  const parametro = (valor: string, reserva: string) =>
    valor.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim() || reserva;
  nomePaciente = parametro(nomePaciente, "paciente");
  nomeFisio = parametro(nomeFisio, "sua fisioterapeuta");
  dataTexto = parametro(dataTexto, "amanhã");
  horaTexto = parametro(horaTexto, "horário combinado");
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
        type: "template",
        template: {
          name: "lembrete_sessao",
          language: { code: "pt_BR" },
          components: [
            {
              type: "body",
              parameters: [
                { type: "text", text: nomePaciente },
                { type: "text", text: nomeFisio },
                { type: "text", text: dataTexto },
                { type: "text", text: horaTexto },
              ],
            },
            // Payload de cada botão: ação + código do atendimento.
            // Ordem dos botões do modelo aprovado:
            // 0 Confirmar, 1 Remarcar, 2 Cancelar.
            ...["confirmar", "remarcar", "cancelar"].map((acao, indice) => ({
              type: "button",
              sub_type: "quick_reply",
              index: String(indice),
              parameters: [
                { type: "payload", payload: `${acao}:${atendimentoId}` },
              ],
            })),
          ],
        },
      }),
    },
  );

  const corpo = comoRegistro(await resposta.json().catch(() => null));
  if (!resposta.ok) {
    // Registra código e mensagem da Meta (sem token e sem telefone)
    // para o próximo 400 não ficar mudo: ex. 132000 = nº de
    // parâmetros, 132001 = modelo/idioma, 131030 = destinatário
    // fora da lista permitida, 132012 = formato do parâmetro.
    const erro = comoRegistro(corpo?.error);
    const detalhe = comoRegistro(erro?.error_data);
    const erroMeta = [
      comoTexto(erro?.code) || String(erro?.code ?? ""),
      comoTexto(erro?.message),
      comoTexto(detalhe?.details),
    ].filter(Boolean).join(" - ");
    console.error("Meta recusou o lembrete.", {
      status: resposta.status,
      erro_meta: erroMeta,
    });
    return { wamid: null, erroMeta: erroMeta || `HTTP ${resposta.status}` };
  }
  const mensagens = Array.isArray(corpo?.messages) ? corpo.messages : [];
  const primeira = comoRegistro(mensagens[0]);
  return { wamid: primeira ? comoTexto(primeira.id) || null : null };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!CRON_SECRET) {
    console.error("WHATSAPP_CRON_SECRET não configurado; envio recusado.");
    return Response.json({ erro: "nao_configurado" }, { status: 500 });
  }
  const segredoRecebido = req.headers.get("x-cron-secret") ?? "";
  if (!compararTextoSeguro(segredoRecebido, CRON_SECRET)) {
    return Response.json({ erro: "nao_autorizado" }, { status: 401 });
  }
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    return Response.json({ erro: "whatsapp_nao_configurado" }, { status: 500 });
  }

  const corpo = comoRegistro(await req.json().catch(() => null)) ?? {};
  const simular = corpo.simular === true;
  const atendimentoIdPedido = comoTexto(corpo.atendimento_id);

  const supabase = getSupabase();
  let consulta = supabase
    .from("atendimentos")
    .select(
      "id, paciente_id, data_hora, status, confirmacao_status, pacientes(nome_completo, telefone, fisioterapeuta_id)",
    )
    .neq("status", "cancelado")
    .neq("status", "faltou")
    .order("data_hora", { ascending: true })
    .limit(200);

  if (atendimentoIdPedido) {
    consulta = consulta.eq("id", atendimentoIdPedido);
  } else {
    const { inicio, fim } = janelaAmanhaSaoPaulo();
    consulta = consulta
      .gte("data_hora", inicio)
      .lt("data_hora", fim)
      .eq("confirmacao_status", "pendente");
  }

  const { data: atendimentosBrutos, error: erroBusca } = await consulta;
  if (erroBusca) {
    console.error("Falha ao buscar sessões de amanhã.", {
      codigo: erroBusca.code ?? "desconhecido",
      detalhe: erroBusca.message ?? "",
    });
    return Response.json({ erro: "falha_busca" }, { status: 500 });
  }

  const relatorio: Array<Record<string, string>> = [];

  for (const bruto of atendimentosBrutos ?? []) {
    const atendimento = comoRegistro(bruto);
    if (!atendimento) continue;
    const atendimentoId = comoTexto(atendimento.id);
    const paciente = comoRegistro(atendimento.pacientes);
    const nomeCompleto = paciente ? comoTexto(paciente.nome_completo) : "";
    const primeiroNome = nomeCompleto.trim().split(/\s+/)[0] || "paciente";
    // Telefone vem do cadastro do paciente (atendimentos não tem
    // coluna paciente_telefone — ela é das solicitações).
    const telefoneBruto = paciente ? comoTexto(paciente.telefone) : "";

    if (!telefoneBruto || somenteDigitos(telefoneBruto).length < 10) {
      relatorio.push({ atendimento_id: atendimentoId, resultado: "sem_telefone" });
      continue;
    }

    // Trava de teste: fora da lista, não envia de jeito nenhum.
    if (
      MODO_TESTE &&
      !NUMEROS_TESTE.some((n: string) => telefonesEquivalentes(telefoneBruto, n))
    ) {
      relatorio.push({ atendimento_id: atendimentoId, resultado: "pulado_teste" });
      continue;
    }

    if (simular) {
      relatorio.push({ atendimento_id: atendimentoId, resultado: "simulado" });
      continue;
    }

    // Reserva o lembrete antes de enviar (idempotência). Se já existe
    // e não falhou, esta sessão já foi lembrada: pula.
    const { data: existente } = await supabase
      .from("whatsapp_lembretes")
      .select("id, status, wamid")
      .eq("atendimento_id", atendimentoId)
      .maybeSingle();
    const existenteRegistro = comoRegistro(existente);
    if (
      existenteRegistro &&
      !(comoTexto(existenteRegistro.status) === "falhou" &&
        !comoTexto(existenteRegistro.wamid))
    ) {
      relatorio.push({ atendimento_id: atendimentoId, resultado: "ja_enviado" });
      continue;
    }
    if (!existenteRegistro) {
      const { error: erroReserva } = await supabase
        .from("whatsapp_lembretes")
        .insert({
          atendimento_id: atendimentoId,
          paciente_id: comoTexto(atendimento.paciente_id) || null,
          telefone: telefoneParaMeta(telefoneBruto),
          status: "enviado",
        });
      if (erroReserva) {
        relatorio.push({
          atendimento_id: atendimentoId,
          resultado: erroReserva.code === "23505" ? "ja_enviado" : "falha_reserva",
        });
        continue;
      }
    }

    // Nome da fisio responsável (perfil), com reserva genérica.
    let nomeFisio = "sua fisioterapeuta";
    const fisioId = paciente ? comoTexto(paciente.fisioterapeuta_id) : "";
    if (fisioId) {
      const { data: perfil } = await supabase
        .from("perfis")
        .select("nome_completo")
        .eq("id", fisioId)
        .maybeSingle();
      const nomePerfil = comoTexto(comoRegistro(perfil)?.nome_completo);
      if (nomePerfil) nomeFisio = nomePerfil.trim().split(/\s+/)[0];
    }

    const dataHora = comoTexto(atendimento.data_hora);
    const { wamid, erroMeta } = await enviarTemplate(
      telefoneParaMeta(telefoneBruto),
      atendimentoId,
      primeiroNome,
      nomeFisio,
      formatarParte(dataHora, { day: "2-digit", month: "2-digit" }),
      formatarParte(dataHora, { hour: "2-digit", minute: "2-digit", hour12: false }),
    );

    await supabase
      .from("whatsapp_lembretes")
      .update(
        wamid
          ? { status: "enviado", wamid, telefone: telefoneParaMeta(telefoneBruto) }
          : { status: "falhou" },
      )
      .eq("atendimento_id", atendimentoId);

    relatorio.push({
      atendimento_id: atendimentoId,
      resultado: wamid ? "enviado" : "falhou",
      ...(erroMeta ? { erro_meta: erroMeta } : {}),
    });
  }

  return Response.json({
    modo_teste: MODO_TESTE,
    simulacao: simular,
    total: relatorio.length,
    relatorio,
  });
});

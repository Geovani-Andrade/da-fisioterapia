import { createClient } from "npm:@supabase/supabase-js@2";

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

// IDs autorizados: Geovani e Debora
const CHATS_AUTORIZADOS = new Set<number>([342900160, 6729181598]);
const TZ = "America/Sao_Paulo";
const OFFSET = "-03:00";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

interface PayloadPendente {
  acao: "cadastrar" | "agendar" | "cadastrar_e_agendar";
  paciente_id: string | null;
  nome_paciente: string;
  telefone: string | null;
  tipo_atendimento: "clinica" | "domiciliar";
  dias_semana: number[] | null;
  hora: string | null;
  duracao_minutos: number;
  data_inicio: string;
  semanas: number | null;
  infinito: boolean;
  recorrente: boolean;
  observacoes: string | null;
}

interface AtendimentoRow {
  id: string;
  paciente_id: string;
  data_hora: string;
  duracao_minutos: number | null;
  tipo_atendimento: string | null;
  observacoes: string | null;
  status: string;
}

type SnapshotDesfazer =
  | { acao: "agendamento_pontual"; atendimento_id: string }
  | {
      acao: "reagendamento";
      atendimento_id: string;
      data_hora_anterior: string;
      status_anterior: string;
    }
  | { acao: "cancelamento"; atendimentos: AtendimentoRow[] }
  | {
      acao: "recorrencia";
      recorrencia_id: string;
      atendimento_ids: string[];
    };

// ---------- Telegram Helpers ----------

async function enviarTelegram(
  chatId: number,
  text: string,
  replyMarkup?: { inline_keyboard: InlineButton[][] }
) {
  if (!TELEGRAM_BOT_TOKEN) return;
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
      signal: AbortSignal.timeout(4000),
    });
  } catch (err) {
    console.error("Erro ao enviar para o Telegram:", err);
  }
}

async function editarMensagemTelegram(
  chatId: number,
  messageId: number | undefined,
  text: string,
  replyMarkup?: { inline_keyboard: InlineButton[][] }
) {
  if (!TELEGRAM_BOT_TOKEN || !messageId) {
    await enviarTelegram(chatId, text, replyMarkup);
    return;
  }
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/editMessageText`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: messageId,
          text,
          ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
        }),
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) {
      await enviarTelegram(chatId, text, replyMarkup);
    }
  } catch {
    await enviarTelegram(chatId, text, replyMarkup);
  }
}

async function removerBotoesMensagem(
  chatId: number,
  messageId: number | undefined
) {
  if (!TELEGRAM_BOT_TOKEN || !messageId) return;
  try {
    await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/editMessageReplyMarkup`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: messageId,
          reply_markup: { inline_keyboard: [] },
        }),
        signal: AbortSignal.timeout(3000),
      }
    );
  } catch {
    // silencia se já foi editada
  }
}

async function responderCallback(callbackQueryId: string, text?: string) {
  if (!TELEGRAM_BOT_TOKEN) return;
  try {
    await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/answerCallbackQuery`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callback_query_id: callbackQueryId,
          text: text ?? "OK",
          show_alert: false,
        }),
        signal: AbortSignal.timeout(4000),
      }
    );
  } catch (err) {
    console.error("Erro ao responder callback:", err);
  }
}

function linkWhatsApp(
  telefone: string | null | undefined,
  mensagem: string
): string | null {
  if (!telefone) return null;
  let num = telefone.replace(/\D/g, "");
  if (num.length < 10) return null;
  if (!num.startsWith("55")) num = `55${num}`;
  return `https://wa.me/${num}?text=${encodeURIComponent(mensagem)}`;
}

function executarEmBackground(promise: Promise<unknown>) {
  const edgeRuntime = (
    globalThis as unknown as {
      EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void };
    }
  ).EdgeRuntime;

  if (edgeRuntime?.waitUntil) {
    edgeRuntime.waitUntil(promise);
  } else {
    promise.catch((err) => console.error("Erro em background:", err));
  }
}

// ---------- Date & Text Helpers ----------

function hojeBR(): { dia: string; mes: string; ano: string; isoDate: string } {
  const [dia, mes, ano] = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
    .format(new Date())
    .split("/");
  return { dia, mes, ano, isoDate: `${ano}-${mes}-${dia}` };
}

function parseDataBR(dataStr?: string): string {
  if (!dataStr) return hojeBR().isoDate;
  const [d, m, a] = dataStr.split("/");
  const ano = a ? (a.length === 2 ? `20${a}` : a) : hojeBR().ano;
  return `${ano}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

function formatDateBR(isoDate: string): string {
  const [a, m, d] = isoDate.split("-");
  return `${d}/${m}/${a}`;
}

function formatHoraBR(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

function ultimoDiaDoMes(ano: number, mes: number): number {
  return new Date(ano, mes, 0).getDate();
}

function addDays(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T12:00:00${OFFSET}`);
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diaSemanaISO(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00${OFFSET}`).getDay();
}

function normalizarTexto(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function limparTranscricaoVoz(texto: string): string {
  return texto
    .replace(/\b(é+|ãh+|hum+|tipo assim|né)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
}

function acaoVozEhSensivel(texto: string): boolean {
  const t = normalizarTexto(texto);
  return /\b(alta|encerrar|cancelar|feriado|bloquear|mudar valor|todo|toda|todos|todas|semanal|recorrente|por\s+\d+\s+semanas?)\b/.test(
    t
  );
}

function detectarMimeAudio(
  filePath: string,
  mimeType?: string
): string {
  if (mimeType && mimeType.startsWith("audio/")) return mimeType;
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".webm")) return "audio/webm";
  return "audio/ogg";
}

function formatarNomeProprio(nome: string): string {
  const minusculas = new Set(["da", "de", "do", "dos", "das", "e"]);
  return nome
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .split(" ")
    .map((parte, idx) => {
      if (idx > 0 && minusculas.has(parte)) return parte;
      return parte.charAt(0).toUpperCase() + parte.slice(1);
    })
    .join(" ");
}

function extrairValorIsolado(texto: string): number | null {
  const limpo = texto.trim();
  const apenasNumero = limpo.match(
    /^(?:r\$)?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:reais|r\$)?$/i
  );
  if (apenasNumero) {
    const val = parseFloat(apenasNumero[1].replace(",", "."));
    return Number.isFinite(val) && val > 0 ? val : null;
  }

  const comRotulo =
    texto.match(/(?:valor|r\$)\s*(\d+(?:[.,]\d{1,2})?)/i) ??
    texto.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:reais|r\$)/i);
  if (comRotulo) {
    const val = parseFloat(comRotulo[1].replace(",", "."));
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  return null;
}

function extrairDiasSemana(texto: string): number[] | null {
  const t = normalizarTexto(texto);
  const dias = new Set<number>();

  if (
    /(segunda\s*(a|ate)\s*sexta|seg\s*(a|ate)\s*sex|todos os dias uteis)/.test(t)
  ) {
    [1, 2, 3, 4, 5].forEach((d) => dias.add(d));
  }
  if (/(segunda\s*(a|ate)\s*quinta|seg\s*(a|ate)\s*qui)/.test(t)) {
    [1, 2, 3, 4].forEach((d) => dias.add(d));
  }
  if (/(segunda\s*(a|ate)\s*sabado|seg\s*(a|ate)\s*sab)/.test(t)) {
    [1, 2, 3, 4, 5, 6].forEach((d) => dias.add(d));
  }

  if (/\b(domingo|dom)\b/.test(t)) dias.add(0);
  if (/\b(segunda|seg)\b/.test(t)) dias.add(1);
  if (/\b(terca|ter)\b/.test(t)) dias.add(2);
  if (/\b(quarta|qua)\b/.test(t)) dias.add(3);
  if (/\b(quinta|qui)\b/.test(t)) dias.add(4);
  if (/\b(sexta|sex)\b/.test(t)) dias.add(5);
  if (/\b(sabado|sab)\b/.test(t)) dias.add(6);

  return dias.size > 0 ? Array.from(dias).sort((a, b) => a - b) : null;
}

function extrairHora(texto: string): string | null {
  const m1 = texto.match(/\b(\d{1,2}):(\d{2})\b/);
  if (m1) return `${m1[1].padStart(2, "0")}:${m1[2]}`;

  const t = normalizarTexto(texto);
  const m2 = t.match(
    /\b(?:as|a|hora|horas|h)\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:horas|hora|h)\b/
  );
  const h = m2?.[1] ?? m2?.[2];
  if (h) return `${h.padStart(2, "0")}:00`;
  return null;
}

function resolverReferenciaData(expr: string): string | null {
  const e = normalizarTexto(expr).trim();
  if (!e) return null;
  if (/\bhoje\b/.test(e)) return hojeBR().isoDate;
  if (/\bamanha\b/.test(e)) return addDays(hojeBR().isoDate, 1);
  if (/\bdepois de amanha\b/.test(e)) return addDays(hojeBR().isoDate, 2);

  const m = e.match(/\b(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b/);
  if (m) return parseDataBR(m[1]);

  const mapaDias: Record<string, number> = {
    domingo: 0,
    dom: 0,
    segunda: 1,
    seg: 1,
    terca: 2,
    ter: 2,
    quarta: 3,
    qua: 3,
    quinta: 4,
    qui: 4,
    sexta: 5,
    sex: 5,
    sabado: 6,
    sab: 6,
  };
  for (const [palavra, alvoDow] of Object.entries(mapaDias)) {
    if (new RegExp(`\\b${palavra}\\b`).test(e)) {
      const hoje = hojeBR().isoDate;
      const atualDow = diaSemanaISO(hoje);
      let diff = (alvoDow - atualDow + 7) % 7;
      if (diff === 0) diff = 7;
      return addDays(hoje, diff);
    }
  }
  return null;
}

function pareceRecorrenciaExplicita(
  texto: string,
  temDataPontual: boolean
): boolean {
  const t = normalizarTexto(texto);
  if (
    /\b(todo|toda|todos|todas|semanal|recorrente|por\s+\d+\s+semanas?|todo\s+dia|todos\s+os\s+dias)\b/.test(
      t
    )
  ) {
    return true;
  }
  if (
    /\b(segunda\s*(a|ate)\s*sexta|seg\s*(a|ate)\s*sex|todos os dias uteis)\b/.test(
      t
    )
  ) {
    return true;
  }
  if (!temDataPontual && extrairDiasSemana(texto) !== null) {
    return true;
  }
  return false;
}

function parserLocalSemIA(texto: string) {
  const tNorm = normalizarTexto(texto);
  const temCadastrar = /\bcadastr\w*/i.test(tNorm);
  const temAgendar = /\b(agend\w*|marc\w*|encaix\w*)\b/i.test(tNorm);

  if (!temCadastrar && !temAgendar) return null;

  const valor_sessao = extrairValorIsolado(texto);

  const telMatch = texto.match(
    /(?:telefone|fone|tel|zap|whats)\s*:?\s*([\d\s()-]{8,})/i
  );
  const telefone = telMatch ? telMatch[1].replace(/\D/g, "") : null;

  const obsMatch = texto.match(
    /(?:observa[cç][aã]o|observacoes|obs|coloque a observacao)\s*:?\s*(.+)$/i
  );
  const observacoes = obsMatch ? obsMatch[1].trim() : null;

  const semMatch = texto.match(/por\s+(\d+)\s+semanas?/i);
  const semanas = semMatch ? parseInt(semMatch[1], 10) : null;

  const tipo_atendimento = /\b(domiciliar|em casa|casa)\b/i.test(tNorm)
    ? "domiciliar"
    : "clinica";

  const data_inicio = resolverReferenciaData(texto);
  const temDataPontual = data_inicio !== null;
  const recorrente = pareceRecorrenciaExplicita(texto, temDataPontual);

  let nome_paciente: string | null = null;
  const nomeMatch = texto.match(
    /(?:cadast\w*|agend\w*|marc\w*|encaix\w*)\s+([A-Za-zÀ-ÿ\s]+?)(?=\s+(?:para\b|hoje\b|amanh[aã]\b|e\s+agenda|agenda|telefone|fone|valor|dia|segunda|terca|terça|quarta|quinta|sexta|sabado|sábado|domingo|as\s+\d|às\s+\d|\d{1,2}\s*(?:h|horas?)|\d{1,2}\/\d{1,2}|por\s+\d|$))/i
  );
  if (nomeMatch) {
    const limpo = nomeMatch[1]
      .replace(/\b(la|lo|a|o|para|de|do|da)\b$/i, "")
      .trim();
    if (limpo) nome_paciente = formatarNomeProprio(limpo);
  }

  return {
    acao:
      temCadastrar && temAgendar
        ? "cadastrar_e_agendar"
        : temCadastrar
        ? "cadastrar"
        : "agendar",
    nome_paciente,
    telefone,
    valor_sessao,
    tipo_atendimento,
    dias_semana: recorrente ? extrairDiasSemana(texto) : null,
    hora: extrairHora(texto),
    duracao_minutos: 50,
    data_inicio,
    semanas,
    infinito: recorrente && semanas === null,
    recorrente,
    observacoes,
    pergunta_faltante: null,
  };
}

// ---------- Database Helpers ----------

async function limparUpdatesAntigos() {
  try {
    const corte = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
    await supabase.from("telegram_updates").delete().lt("criado_em", corte);
  } catch {
    // ignora se a tabela não tiver coluna criado_em
  }
}

async function buscarPacientesPorNome(nome: string) {
  const termo = nome.trim();
  const { data } = await supabase
    .from("pacientes")
    .select(
      "id, nome_completo, telefone, valor_sessao, tipo_atendimento, observacoes"
    )
    .ilike("nome_completo", `%${termo}%`)
    .limit(5);
  return data ?? [];
}

async function enviarInfoPaciente(chatId: number, pacienteId: string) {
  const { data: p } = await supabase
    .from("pacientes")
    .select(
      "id, nome_completo, telefone, valor_sessao, tipo_atendimento, observacoes"
    )
    .eq("id", pacienteId)
    .maybeSingle();

  if (!p) {
    await enviarTelegram(chatId, "⚠️ Paciente não encontrado.");
    return;
  }

  const { data: prox } = await supabase
    .from("atendimentos")
    .select("data_hora")
    .eq("paciente_id", p.id)
    .neq("status", "cancelado")
    .gte("data_hora", new Date().toISOString())
    .order("data_hora", { ascending: true })
    .limit(5);

  const datas = (prox ?? [])
    .map(
      (a: any) =>
        `${formatDateBR(a.data_hora.slice(0, 10))} ${formatHoraBR(a.data_hora)}`
    )
    .join(", ");

  const nomeFmt = formatarNomeProprio(p.nome_completo);
  const proxTexto =
    prox && prox.length > 0
      ? `dia ${formatDateBR(prox[0].data_hora.slice(0, 10))} às ${formatHoraBR(
          prox[0].data_hora
        )}`
      : "sua próxima sessão de fisioterapia";
  const wa = linkWhatsApp(
    p.telefone,
    `Olá, ${nomeFmt}! Tudo bem? Passando para confirmar seu atendimento na DA Fisioterapia ${proxTexto}.`
  );

  const teclado: InlineButton[][] = [];
  if (wa) teclado.push([{ text: "📲 Avisar no WhatsApp", url: wa }]);

  await enviarTelegram(
    chatId,
    `👤 ${nomeFmt}\n` +
      `💵 Valor: R$ ${Number(p.valor_sessao ?? 0).toFixed(2)}\n` +
      `📞 Tel: ${p.telefone || "não informado"}\n` +
      `📝 Obs: ${p.observacoes || "—"}\n` +
      `📅 Próximos: ${datas || "nenhum"}`,
    teclado.length > 0 ? { inline_keyboard: teclado } : undefined
  );
}

async function enviarHistoricoPaciente(chatId: number, nomeBusca: string) {
  const matches = await buscarPacientesPorNome(nomeBusca);
  if (matches.length !== 1) {
    await enviarTelegram(
      chatId,
      `⚠️ Encontrei ${matches.length} paciente(s) para "${nomeBusca}".`
    );
    return;
  }
  const p = matches[0];
  const { data: sessoes } = await supabase
    .from("atendimentos")
    .select("data_hora, status, tipo_atendimento")
    .eq("paciente_id", p.id)
    .order("data_hora", { ascending: false })
    .limit(8);

  if (!sessoes || sessoes.length === 0) {
    await enviarTelegram(
      chatId,
      `🗂️ Sem histórico de sessões para ${formatarNomeProprio(
        p.nome_completo
      )}.`
    );
    return;
  }

  const linhas = sessoes.map(
    (s: any) =>
      `• ${formatDateBR(s.data_hora.slice(0, 10))} ${formatHoraBR(
        s.data_hora
      )} — ${s.status}`
  );
  await enviarTelegram(
    chatId,
    `🗂️ Histórico de ${formatarNomeProprio(p.nome_completo)}:\n${linhas.join(
      "\n"
    )}`
  );
}

async function registrarHistorico(
  chatId: number,
  snapshot: SnapshotDesfazer
) {
  const payload = {
    chat_id: chatId,
    acao: snapshot.acao,
    snapshot,
    criado_em: new Date().toISOString(),
  };
  const { error } = await supabase.from("telegram_historico").insert(payload);
  if (error) {
    await supabase.from("telegram_historico").upsert(payload);
  }
}

async function desfazerUltimaAcao(chatId: number): Promise<string> {
  const { data: rows } = await supabase
    .from("telegram_historico")
    .select("*")
    .eq("chat_id", chatId)
    .order("criado_em", { ascending: false })
    .limit(1);

  const hist = rows?.[0];
  if (!hist) return "⚠️ Não há ação recente para desfazer.";

  const snap = hist.snapshot as SnapshotDesfazer;

  if (snap.acao === "agendamento_pontual" && snap.atendimento_id) {
    await supabase.from("atendimentos").delete().eq("id", snap.atendimento_id);
  } else if (
    snap.acao === "reagendamento" &&
    snap.atendimento_id &&
    snap.data_hora_anterior
  ) {
    await supabase
      .from("atendimentos")
      .update({
        data_hora: snap.data_hora_anterior,
        status: snap.status_anterior ?? "agendado",
      })
      .eq("id", snap.atendimento_id);
  } else if (snap.acao === "cancelamento" && Array.isArray(snap.atendimentos)) {
    for (const a of snap.atendimentos) {
      await supabase.from("atendimentos").insert({
        id: a.id,
        paciente_id: a.paciente_id,
        data_hora: a.data_hora,
        duracao_minutos: a.duracao_minutos ?? 50,
        tipo_atendimento: a.tipo_atendimento ?? "clinica",
        observacoes: a.observacoes ?? null,
        status: a.status ?? "agendado",
      });
    }
  } else if (snap.acao === "recorrencia" && snap.recorrencia_id) {
    if (Array.isArray(snap.atendimento_ids) && snap.atendimento_ids.length > 0) {
      await supabase
        .from("atendimentos")
        .delete()
        .in("id", snap.atendimento_ids);
    }
    await supabase
      .from("recorrencias")
      .delete()
      .eq("id", snap.recorrencia_id);
  }

  if (hist.id !== undefined) {
    await supabase.from("telegram_historico").delete().eq("id", hist.id);
  } else {
    await supabase.from("telegram_historico").delete().eq("chat_id", chatId);
  }

  return "↩️ Última ação desfeita com sucesso.";
}

async function verificarConflito(
  inicioIso: string,
  duracaoMin: number,
  ignorarAtendimentoId?: string
): Promise<string | null> {
  const inicioMs = new Date(inicioIso).getTime();
  const fimMs = inicioMs + duracaoMin * 60_000;
  const fimIso = new Date(fimMs).toISOString();

  const { data: bloqueios } = await supabase
    .from("horarios_bloqueados")
    .select("motivo, dia_inteiro, data_inicio, data_fim")
    .lte("data_inicio", fimIso)
    .gte("data_fim", inicioIso);

  if (bloqueios && bloqueios.length > 0) {
    const b = bloqueios[0];
    return b.dia_inteiro
      ? `feriado/bloqueio (${b.motivo ?? "sem motivo"})`
      : `bloqueio (${b.motivo ?? "indisponível"})`;
  }

  const { data: agendas } = await supabase
    .from("atendimentos")
    .select("id, data_hora, duracao_minutos, status, pacientes(nome_completo)")
    .neq("status", "cancelado")
    .gte("data_hora", new Date(inicioMs - 4 * 3600_000).toISOString())
    .lte("data_hora", new Date(fimMs + 4 * 3600_000).toISOString());

  for (const a of agendas ?? []) {
    if (ignorarAtendimentoId && a.id === ignorarAtendimentoId) continue;
    const aIni = new Date(a.data_hora).getTime();
    const aFim = aIni + (a.duracao_minutos ?? 50) * 60_000;
    if (inicioMs < aFim && fimMs > aIni) {
      return `conflito com ${
        (a as any).pacientes?.nome_completo ?? "outro paciente"
      } às ${formatHoraBR(a.data_hora)}`;
    }
  }
  return null;
}

async function gerarSessoesRecorrencia(
  recorrenciaId: string,
  pacienteId: string,
  diasSemana: number[],
  horaLocal: string,
  duracaoMin: number,
  tipoAtendimento: string,
  observacoes: string | null,
  dataInicio: string,
  dataFim: string | null,
  semanasAFrente = 12
) {
  const teto = addDays(hojeBR().isoDate, semanasAFrente * 7);
  const limite = dataFim && dataFim < teto ? dataFim : teto;

  let inseridos = 0;
  const inseridosIds: string[] = [];
  const conflitos: string[] = [];
  let cursor = dataInicio;

  while (cursor <= limite) {
    if (diasSemana.includes(diaSemanaISO(cursor))) {
      const iso = `${cursor}T${horaLocal}:00${OFFSET}`;
      const conflito = await verificarConflito(iso, duracaoMin);
      if (conflito) {
        conflitos.push(`${formatDateBR(cursor)} ${horaLocal} (${conflito})`);
      } else {
        const { data: criado, error } = await supabase
          .from("atendimentos")
          .insert({
            paciente_id: pacienteId,
            data_hora: iso,
            duracao_minutos: duracaoMin,
            tipo_atendimento: tipoAtendimento,
            observacoes,
            status: "agendado",
          })
          .select("id")
          .single();
        if (!error && criado) {
          inseridos++;
          inseridosIds.push(criado.id);
        }
      }
    }
    cursor = addDays(cursor, 1);
  }

  await supabase
    .from("recorrencias")
    .update({ ultima_geracao_ate: limite })
    .eq("id", recorrenciaId);

  return { inseridos, inseridosIds, conflitos, ate: limite };
}

// ---------- Gemini Helpers ----------

async function transcreverAudioGemini(
  fileId: string,
  mimeHint?: string
): Promise<string | null> {
  if (!TELEGRAM_BOT_TOKEN || !GEMINI_API_KEY) return null;
  try {
    const infoRes = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(
        fileId
      )}`,
      { signal: AbortSignal.timeout(4000) }
    );
    const infoJson = await infoRes.json();
    const filePath: string | undefined = infoJson?.result?.file_path;
    if (!filePath) return null;

    const mimeType = detectarMimeAudio(filePath, mimeHint);
    const audioRes = await fetch(
      `https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${filePath}`,
      { signal: AbortSignal.timeout(8000) }
    );
    const buf = await audioRes.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    const base64 = btoa(bin);

    const gemRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text:
                    "Transcreva este áudio de uma clínica de fisioterapia (DA Fisioterapia) em português do Brasil. " +
                    "Preserve nomes próprios, datas (ex.: DD/MM, hoje, amanhã), horários (ex.: 14:00) e valores em reais. " +
                    "Remova hesitações como 'hum', 'é', 'tipo assim' e não invente palavras. " +
                    "Responda apenas com o texto limpo da transcrição.",
                },
                { inline_data: { mime_type: mimeType, data: base64 } },
              ],
            },
          ],
          generationConfig: { temperature: 0.1 },
        }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!gemRes.ok) return null;
    const gemJson = await gemRes.json();
    const transcricao =
      gemJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return transcricao ? limparTranscricaoVoz(transcricao) : null;
  } catch (err) {
    console.error("Erro ao transcrever áudio:", err);
    return null;
  }
}

async function interpretarComGemini(texto: string) {
  if (!GEMINI_API_KEY) return null;
  const prompt = `Extraia JSON puro da mensagem de clínica de fisioterapia (sem markdown):
{"acao":"cadastrar|agendar|cadastrar_e_agendar|desconhecido","nome_paciente":string|null,"telefone":string|null,"valor_sessao":number|null,"tipo_atendimento":"clinica|domiciliar|null","dias_semana":number[]|null,"hora":string|null,"duracao_minutos":number|null,"data_inicio":string|null,"semanas":number|null,"infinito":boolean,"recorrente":boolean,"observacoes":string|null,"pergunta_faltante":string|null}
Dias: 0=Dom..6=Sab. Hoje: ${hojeBR().isoDate}. Regras: se o usuário disser hoje/amanhã/data específica sem pedir recorrência/semanas, recorrente=false. Nunca invente valor_sessao. Texto: """${texto}"""`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const raw = (await res.json()).candidates?.[0]?.content?.parts?.[0]?.text;
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.error("Timeout/erro no Gemini:", err);
    return null;
  }
}

// ---------- Views & Workflows ----------

async function enviarAgendaDia(
  chatId: number,
  isoDate: string,
  tituloPrefixo = "📅 Agenda"
) {
  const { data } = await supabase
    .from("atendimentos")
    .select(
      "id, data_hora, tipo_atendimento, status, pacientes(nome_completo, telefone)"
    )
    .neq("status", "cancelado")
    .gte("data_hora", `${isoDate}T00:00:00${OFFSET}`)
    .lte("data_hora", `${isoDate}T23:59:59${OFFSET}`)
    .order("data_hora", { ascending: true });

  if (!data || data.length === 0) {
    await enviarTelegram(
      chatId,
      `${tituloPrefixo} ${formatDateBR(isoDate)}: sem atendimentos.`
    );
    return;
  }

  const linhas = data.map(
    (a: any) =>
      `• ${formatHoraBR(a.data_hora)} — ${
        a.pacientes?.nome_completo
          ? formatarNomeProprio(a.pacientes.nome_completo)
          : "Paciente"
      } (${a.tipo_atendimento})`
  );

  const teclado: InlineButton[][] = data.slice(0, 6).map((a: any) => {
    const horaFmt = formatHoraBR(a.data_hora);
    const nomeFmt = a.pacientes?.nome_completo
      ? formatarNomeProprio(a.pacientes.nome_completo)
      : "paciente";
    const row: InlineButton[] = [
      { text: `❌ ${horaFmt}`, callback_data: `canc:${a.id}` },
      { text: `🔄 +1d ${horaFmt}`, callback_data: `reag1d:${a.id}` },
    ];
    const wa = linkWhatsApp(
      a.pacientes?.telefone,
      `Olá, ${nomeFmt}! Confirmando sua sessão de fisioterapia na DA Fisioterapia no dia ${formatDateBR(
        isoDate
      )} às ${horaFmt}.`
    );
    if (wa) {
      row.push({ text: "📲 Zap", url: wa });
    }
    return row;
  });

  await enviarTelegram(
    chatId,
    `${tituloPrefixo} ${formatDateBR(isoDate)}:\n${linhas.join("\n")}`,
    { inline_keyboard: teclado }
  );
}

async function enviarResumoMes(chatId: number, ref: string) {
  const [mm, aa] = ref.split("/");
  const lastDay = ultimoDiaDoMes(Number(aa), Number(mm));
  const { data } = await supabase
    .from("atendimentos")
    .select("data_hora, status, pacientes(valor_sessao)")
    .gte("data_hora", `${aa}-${mm}-01T00:00:00${OFFSET}`)
    .lte(
      "data_hora",
      `${aa}-${mm}-${String(lastDay).padStart(2, "0")}T23:59:59${OFFSET}`
    );

  const agoraMs = Date.now();
  let realizadasQtd = 0;
  let realizadasValor = 0;
  let previstasQtd = 0;
  let previstasValor = 0;
  let canceladasQtd = 0;

  for (const item of data ?? []) {
    const status = String(item.status ?? "agendado");
    const valor = Number((item as any).pacientes?.valor_sessao ?? 0);
    if (status === "cancelado") {
      canceladasQtd++;
      continue;
    }
    const isRealizada =
      status === "realizado" ||
      status === "concluido" ||
      new Date(item.data_hora).getTime() <= agoraMs;

    if (isRealizada) {
      realizadasQtd++;
      realizadasValor += valor;
    } else {
      previstasQtd++;
      previstasValor += valor;
    }
  }

  const totalGeral = realizadasValor + previstasValor;
  await enviarTelegram(
    chatId,
    `💰 Resumo ${ref}\n` +
      `✅ Realizadas: ${realizadasQtd} (R$ ${realizadasValor.toFixed(2)})\n` +
      `📅 A realizar: ${previstasQtd} (R$ ${previstasValor.toFixed(2)})\n` +
      `❌ Canceladas: ${canceladasQtd}\n` +
      `📊 Total previsto: R$ ${totalGeral.toFixed(2)}`
  );
}

async function concluirCadastroEAgendamento(
  chatId: number,
  payload: PayloadPendente,
  valorSessao: number
) {
  let pacienteId: string;
  let nomeOficial = formatarNomeProprio(payload.nome_paciente);

  if (payload.paciente_id) {
    pacienteId = payload.paciente_id;
    await supabase
      .from("pacientes")
      .update({
        nome_completo: nomeOficial,
        valor_sessao: valorSessao,
        ...(payload.observacoes ? { observacoes: payload.observacoes } : {}),
      })
      .eq("id", pacienteId);
  } else {
    const { data: novo, error } = await supabase
      .from("pacientes")
      .insert({
        nome_completo: nomeOficial,
        telefone: payload.telefone ?? "",
        valor_sessao: valorSessao,
        tipo_atendimento: payload.tipo_atendimento,
        observacoes: payload.observacoes,
      })
      .select("id, nome_completo")
      .single();
    if (error || !novo) {
      await enviarTelegram(chatId, `❌ Erro ao cadastrar: ${error?.message}`);
      return;
    }
    pacienteId = novo.id;
    nomeOficial = formatarNomeProprio(novo.nome_completo);
  }

  if (payload.acao === "cadastrar") {
    await enviarTelegram(
      chatId,
      `✅ Paciente cadastrado: ${nomeOficial} (Valor: R$ ${valorSessao.toFixed(
        2
      )}).`
    );
    return;
  }

  if (!payload.hora) {
    await enviarTelegram(
      chatId,
      `✅ ${nomeOficial} salvo com valor R$ ${valorSessao.toFixed(
        2
      )}. Informe um horário (ex.: 14:00) para agendar.`
    );
    return;
  }

  const horaLocal = String(payload.hora).padStart(5, "0");
  const dataInicio = payload.data_inicio ?? hojeBR().isoDate;

  if (!payload.recorrente) {
    const iso = `${dataInicio}T${horaLocal}:00${OFFSET}`;
    const conflito = await verificarConflito(iso, payload.duracao_minutos);
    if (conflito) {
      await enviarTelegram(
        chatId,
        `⚠️ Conflito ao agendar ${nomeOficial} em ${formatDateBR(
          dataInicio
        )} às ${horaLocal}: ${conflito}.`
      );
      return;
    }

    const { data: criado, error: insErr } = await supabase
      .from("atendimentos")
      .insert({
        paciente_id: pacienteId,
        data_hora: iso,
        duracao_minutos: payload.duracao_minutos,
        tipo_atendimento: payload.tipo_atendimento,
        observacoes: payload.observacoes,
        status: "agendado",
      })
      .select("id")
      .single();

    if (insErr || !criado) {
      await enviarTelegram(chatId, `❌ Erro ao agendar: ${insErr?.message}`);
      return;
    }

    await registrarHistorico(chatId, {
      acao: "agendamento_pontual",
      atendimento_id: criado.id,
    });

    let resp =
      `✅ Agendado (pontual): ${nomeOficial}\n` +
      `Data: ${formatDateBR(dataInicio)} às ${horaLocal}\n` +
      `Valor: R$ ${valorSessao.toFixed(2)}`;
    if (payload.observacoes) resp += `\nObs: ${payload.observacoes}`;
    await enviarTelegram(chatId, resp, {
      inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: "undo" }]],
    });
    return;
  }

  const dias =
    Array.isArray(payload.dias_semana) && payload.dias_semana.length > 0
      ? payload.dias_semana
      : [diaSemanaISO(dataInicio)];
  const dataFim =
    payload.semanas && !payload.infinito
      ? addDays(dataInicio, payload.semanas * 7 - 1)
      : null;

  const { data: rec } = await supabase
    .from("recorrencias")
    .insert({
      paciente_id: pacienteId,
      dias_semana: dias,
      hora_local: horaLocal,
      duracao_minutos: payload.duracao_minutos,
      tipo_atendimento: payload.tipo_atendimento,
      observacoes: payload.observacoes,
      data_inicio: dataInicio,
      data_fim: dataFim,
      ativa: true,
    })
    .select("id")
    .single();

  const resumoRec = rec
    ? await gerarSessoesRecorrencia(
        rec.id,
        pacienteId,
        dias,
        horaLocal,
        payload.duracao_minutos,
        payload.tipo_atendimento,
        payload.observacoes,
        dataInicio,
        dataFim,
        12
      )
    : { inseridos: 0, inseridosIds: [], conflitos: [], ate: dataInicio };

  if (rec) {
    await registrarHistorico(chatId, {
      acao: "recorrencia",
      recorrencia_id: rec.id,
      atendimento_ids: resumoRec.inseridosIds,
    });
  }

  let resp =
    `✅ Agendado (recorrência): ${nomeOficial} (${horaLocal})\n` +
    `Valor: R$ ${valorSessao.toFixed(2)}\n` +
    `Sessões criadas: ${resumoRec.inseridos} (até ${formatDateBR(
      resumoRec.ate
    )})\n` +
    `Recorrência: ${
      dataFim ? `até ${formatDateBR(dataFim)}` : "infinita (renovação semanal)"
    }`;
  if (payload.observacoes) resp += `\nObs: ${payload.observacoes}`;
  if (resumoRec.conflitos.length > 0) {
    resp += `\n⚠️ ${resumoRec.conflitos.length} conflito(s): ${resumoRec.conflitos
      .slice(0, 3)
      .join("; ")}`;
  }

  await enviarTelegram(chatId, resp, {
    inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: "undo" }]],
  });
}

async function processarTexto(chatId: number, text: string) {
  const { data: pendencia } = await supabase
    .from("telegram_pendencias")
    .select("chat_id, tipo, payload")
    .eq("chat_id", chatId)
    .maybeSingle();

  if (pendencia && pendencia.tipo === "valor_sessao") {
    if (/^(cancelar|descartar)$/i.test(text)) {
      await supabase.from("telegram_pendencias").delete().eq("chat_id", chatId);
      await enviarTelegram(chatId, "🗑️ Pendência cancelada.");
      return;
    }

    const valorInformado = extrairValorIsolado(text);
    if (valorInformado === null) {
      const nomePend = formatarNomeProprio(
        (pendencia.payload as PayloadPendente)?.nome_paciente ?? "paciente"
      );
      await enviarTelegram(
        chatId,
        `💵 Qual o valor da sessão para ${nomePend}?`,
        {
          inline_keyboard: [
            [
              { text: "R$ 60", callback_data: "val:60" },
              { text: "R$ 80", callback_data: "val:80" },
              { text: "R$ 100", callback_data: "val:100" },
            ],
            [{ text: "❌ Cancelar", callback_data: "val:cancel" }],
          ],
        }
      );
      return;
    }

    await supabase.from("telegram_pendencias").delete().eq("chat_id", chatId);
    await concluirCadastroEAgendamento(
      chatId,
      pendencia.payload as PayloadPendente,
      valorInformado
    );
    return;
  }

  if (/^(\/start|ajuda|help)$/i.test(text)) {
    await enviarTelegram(
      chatId,
      "🩺 DA Fisioterapia — Bot ativo\n\n" +
        "• listar [DD/MM] | agenda amanha | agenda semana\n" +
        "• info <nome> | proximos <nome> | historico <nome>\n" +
        "• mudar valor <nome> para <valor>\n" +
        "• reagende <nome> [de] <hoje|amanha|sexta|DD/MM> [HH:MM] para <hoje|amanha|sexta|DD/MM> [HH:MM]\n" +
        "• cancelar <nome> <DD/MM> [HH:MM]\n" +
        "• desfazer (reverte a última ação)\n" +
        "• alta <nome>\n" +
        "• bloquear <DD/MM> <HH:MM> ate <HH:MM> [motivo]\n" +
        "• feriado <DD/MM> [motivo]\n" +
        "• resumo [MM/AAAA]\n" +
        "• Áudio ou texto livre para cadastrar/agendar"
    );
    return;
  }

  if (/^desfazer$/i.test(text)) {
    const msgUndo = await desfazerUltimaAcao(chatId);
    await enviarTelegram(chatId, msgUndo);
    return;
  }

  const mHist = text.match(/^historico\s+(.+)$/i);
  if (mHist) {
    await enviarHistoricoPaciente(chatId, mHist[1]);
    return;
  }

  const mInfo = text.match(/^(?:info|buscar|paciente|proximos)\s+(.+)$/i);
  if (mInfo) {
    const matches = await buscarPacientesPorNome(mInfo[1]);
    if (matches.length === 0) {
      await enviarTelegram(
        chatId,
        `⚠️ Nenhum paciente encontrado para "${mInfo[1]}".`
      );
      return;
    }
    if (matches.length > 1) {
      await enviarTelegram(chatId, "Selecione o paciente:", {
        inline_keyboard: matches.map((p) => [
          {
            text: formatarNomeProprio(p.nome_completo),
            callback_data: `info:${p.id}`,
          },
        ]),
      });
      return;
    }
    await enviarInfoPaciente(chatId, matches[0].id);
    return;
  }

  const mMudarValor = text.match(
    /^mudar\s+valor\s+(?:d[oa]\s+)?(.+?)\s+(?:para|pro|pra)\s+r?\$?\s*(\d+(?:[.,]\d{1,2})?)$/i
  );
  if (mMudarValor) {
    const matches = await buscarPacientesPorNome(mMudarValor[1]);
    if (matches.length !== 1) {
      await enviarTelegram(
        chatId,
        `⚠️ Encontrei ${matches.length} paciente(s) para "${mMudarValor[1]}".`
      );
      return;
    }
    const novoValor = parseFloat(mMudarValor[2].replace(",", "."));
    const p = matches[0];
    await supabase
      .from("pacientes")
      .update({ valor_sessao: novoValor })
      .eq("id", p.id);
    await enviarTelegram(
      chatId,
      `💵 Valor atualizado: ${formatarNomeProprio(
        p.nome_completo
      )} → R$ ${novoValor.toFixed(2)}`
    );
    return;
  }

  if (/^(?:listar|agenda)\s+semana$/i.test(text)) {
    const hoje = hojeBR().isoDate;
    const fim = addDays(hoje, 6);
    const { data } = await supabase
      .from("atendimentos")
      .select("data_hora, tipo_atendimento, pacientes(nome_completo)")
      .neq("status", "cancelado")
      .gte("data_hora", `${hoje}T00:00:00${OFFSET}`)
      .lte("data_hora", `${fim}T23:59:59${OFFSET}`)
      .order("data_hora", { ascending: true });
    if (!data || data.length === 0) {
      await enviarTelegram(chatId, "📅 Sem atendimentos nos próximos 7 dias.");
      return;
    }
    const linhas = data.map(
      (a: any) =>
        `• ${formatDateBR(a.data_hora.slice(0, 10))} ${formatHoraBR(
          a.data_hora
        )} — ${
          a.pacientes?.nome_completo
            ? formatarNomeProprio(a.pacientes.nome_completo)
            : "Paciente"
        }`
    );
    await enviarTelegram(chatId, `📅 Próximos 7 dias:\n${linhas.join("\n")}`);
    return;
  }

  const mListar = text.match(
    /^(?:listar|agenda)(?:\s+(amanh[aã]|hoje|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))?$/i
  );
  if (mListar) {
    const ref = mListar[1];
    const isoDate = ref
      ? resolverReferenciaData(ref) ?? parseDataBR(ref)
      : hojeBR().isoDate;
    await enviarAgendaDia(chatId, isoDate);
    return;
  }

  const mReag = text.match(
    /^(?:reagend\w*|remarc\w*)\s+(?:dona\s+|seu\s+)?(.+?)\s+(?:(?:de|do|da)\s+)?(hoje|amanh[aã]|depois de amanh[aã]|domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:as|às|a)?\s*(\d{1,2}(?::\d{2})?))?\s+(?:para|pro|pra)\s+(hoje|amanh[aã]|depois de amanh[aã]|domingo|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:as|às|a)?\s*(\d{1,2}(?::\d{2})?))?$/i
  );
  if (mReag) {
    const nomeBusca = mReag[1].replace(/^(?:a|o)\s+/i, "").trim();
    const matches = await buscarPacientesPorNome(nomeBusca);
    if (matches.length === 0) {
      await enviarTelegram(
        chatId,
        `⚠️ Não encontrei paciente com "${nomeBusca}".`
      );
      return;
    }
    if (matches.length > 1) {
      await enviarTelegram(
        chatId,
        `⚠️ Vários pacientes: ${matches
          .map((p) => formatarNomeProprio(p.nome_completo))
          .join(", ")}.`
      );
      return;
    }

    const paciente = matches[0];
    const nomeOficial = formatarNomeProprio(paciente.nome_completo);
    const dataOrigem = resolverReferenciaData(mReag[2]) ?? hojeBR().isoDate;
    const dataDestino = resolverReferenciaData(mReag[4]) ?? dataOrigem;

    const { data: atendimentosDia } = await supabase
      .from("atendimentos")
      .select("id, data_hora, duracao_minutos, status")
      .eq("paciente_id", paciente.id)
      .neq("status", "cancelado")
      .gte("data_hora", `${dataOrigem}T00:00:00${OFFSET}`)
      .lte("data_hora", `${dataOrigem}T23:59:59${OFFSET}`)
      .order("data_hora", { ascending: true });

    let alvo = (atendimentosDia ?? [])[0];
    if (mReag[3]) {
      const horaOrigem = extrairHora(mReag[3]);
      if (horaOrigem) {
        alvo = (atendimentosDia ?? []).find(
          (a) => formatHoraBR(a.data_hora) === horaOrigem
        );
      }
    }

    if (!alvo) {
      await enviarTelegram(
        chatId,
        `⚠️ Sem atendimento ativo para ${nomeOficial} em ${formatDateBR(
          dataOrigem
        )}.`
      );
      return;
    }

    const horaDestino =
      extrairHora(mReag[5] ?? "") ?? formatHoraBR(alvo.data_hora);
    const duracao = alvo.duracao_minutos ?? 50;
    const novoIso = `${dataDestino}T${horaDestino}:00${OFFSET}`;

    const conflito = await verificarConflito(novoIso, duracao, alvo.id);
    if (conflito) {
      await enviarTelegram(chatId, `⚠️ Conflito: ${conflito}.`);
      return;
    }

    await registrarHistorico(chatId, {
      acao: "reagendamento",
      atendimento_id: alvo.id,
      data_hora_anterior: alvo.data_hora,
      status_anterior: alvo.status,
    });

    await supabase
      .from("atendimentos")
      .update({ data_hora: novoIso, status: "reagendado" })
      .eq("id", alvo.id);

    await enviarTelegram(
      chatId,
      `🔄 Reagendado (pontual): ${nomeOficial}\n` +
        `De: ${formatDateBR(dataOrigem)} às ${formatHoraBR(alvo.data_hora)}\n` +
        `Para: ${formatDateBR(dataDestino)} às ${horaDestino}`,
      { inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: "undo" }]] }
    );
    return;
  }

  const mAlta = text.match(/^(?:alta|encerrar)\s+(.+)$/i);
  if (mAlta) {
    const matches = await buscarPacientesPorNome(mAlta[1]);
    if (matches.length !== 1) {
      await enviarTelegram(
        chatId,
        `⚠️ Encontrei ${matches.length} paciente(s) para "${mAlta[1]}".`
      );
      return;
    }
    const p = matches[0];
    const nomeFmt = formatarNomeProprio(p.nome_completo);
    await supabase
      .from("recorrencias")
      .update({ ativa: false })
      .eq("paciente_id", p.id);
    const { data: apagados } = await supabase
      .from("atendimentos")
      .delete()
      .eq("paciente_id", p.id)
      .gte("data_hora", new Date().toISOString())
      .select("id");
    await enviarTelegram(
      chatId,
      `🏁 Alta registrada para ${nomeFmt}. ${
        apagados?.length ?? 0
      } sessão(ões) futura(s) removida(s).`
    );
    return;
  }

  const mFeriado = text.match(
    /^feriado\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(.+))?$/i
  );
  if (mFeriado) {
    const isoDate = parseDataBR(mFeriado[1]);
    await supabase.from("horarios_bloqueados").insert({
      data_inicio: `${isoDate}T00:00:00${OFFSET}`,
      data_fim: `${isoDate}T23:59:59${OFFSET}`,
      motivo: mFeriado[2]?.trim() ?? "Feriado",
      dia_inteiro: true,
    });
    await enviarTelegram(chatId, `🚫 Feriado salvo em ${formatDateBR(isoDate)}.`);
    return;
  }

  const mBloq = text.match(
    /^bloquear\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(\d{1,2}:\d{2})\s+(?:ate|até|a)\s+(\d{1,2}:\d{2})(?:\s+(.+))?$/i
  );
  if (mBloq) {
    const isoDate = parseDataBR(mBloq[1]);
    const h1 = mBloq[2].padStart(5, "0");
    const h2 = mBloq[3].padStart(5, "0");
    await supabase.from("horarios_bloqueados").insert({
      data_inicio: `${isoDate}T${h1}:00${OFFSET}`,
      data_fim: `${isoDate}T${h2}:00${OFFSET}`,
      motivo: mBloq[4]?.trim() ?? "Bloqueio",
      dia_inteiro: false,
    });
    await enviarTelegram(
      chatId,
      `🔒 Bloqueado ${formatDateBR(isoDate)} das ${h1} às ${h2}.`
    );
    return;
  }

  const mCanc = text.match(
    /^cancelar\s+(.+?)\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(\d{1,2}:\d{2}))?$/i
  );
  if (mCanc) {
    const matches = await buscarPacientesPorNome(mCanc[1]);
    if (matches.length !== 1) {
      await enviarTelegram(
        chatId,
        `⚠️ Encontrei ${matches.length} paciente(s) para "${mCanc[1]}".`
      );
      return;
    }
    const p = matches[0];
    const nomeFmt = formatarNomeProprio(p.nome_completo);
    const isoDate = parseDataBR(mCanc[2]);
    let q = supabase.from("atendimentos").select("*").eq("paciente_id", p.id);
    if (mCanc[3]) {
      q = q.eq(
        "data_hora",
        `${isoDate}T${mCanc[3].padStart(5, "0")}:00${OFFSET}`
      );
    } else {
      q = q
        .gte("data_hora", `${isoDate}T00:00:00${OFFSET}`)
        .lte("data_hora", `${isoDate}T23:59:59${OFFSET}`);
    }
    const { data: alvos } = await q;
    if (alvos && alvos.length > 0) {
      await registrarHistorico(chatId, {
        acao: "cancelamento",
        atendimentos: alvos as AtendimentoRow[],
      });
      await supabase
        .from("atendimentos")
        .delete()
        .in(
          "id",
          alvos.map((a: any) => a.id)
        );
    }
    await enviarTelegram(
      chatId,
      `🗑️ ${alvos?.length ?? 0} atendimento(s) cancelado(s) para ${nomeFmt}.`,
      { inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: "undo" }]] }
    );
    return;
  }

  const mResumo = text.match(/^resumo(?:\s+(\d{2}\/\d{4}))?$/i);
  if (mResumo) {
    const ref = mResumo[1] ?? `${hojeBR().mes}/${hojeBR().ano}`;
    await enviarResumoMes(chatId, ref);
    return;
  }

  const parsed = (await interpretarComGemini(text)) ?? parserLocalSemIA(text);
  const nomeLimpo = parsed?.nome_paciente
    ? formatarNomeProprio(String(parsed.nome_paciente))
    : null;
  if (!parsed || !nomeLimpo) {
    await enviarTelegram(
      chatId,
      "🤔 Não entendi o nome/comando. Envie /start para exemplos."
    );
    return;
  }

  const tipo: "clinica" | "domiciliar" =
    parsed.tipo_atendimento === "domiciliar" ? "domiciliar" : "clinica";
  const duracao = parsed.duracao_minutos ?? 50;
  const obs = parsed.observacoes ?? null;
  const existentes = await buscarPacientesPorNome(nomeLimpo);

  const dataInicio = parsed.data_inicio ?? hojeBR().isoDate;
  const temDataPontual =
    parsed.data_inicio != null ||
    /\b(hoje|amanha)\b/.test(normalizarTexto(text));
  const recorrente =
    typeof parsed.recorrente === "boolean"
      ? parsed.recorrente
      : pareceRecorrenciaExplicita(text, temDataPontual);

  if (existentes.length > 1) {
    const pendenteSelecao: PayloadPendente = {
      acao:
        parsed.acao === "cadastrar" || parsed.acao === "cadastrar_e_agendar"
          ? parsed.acao
          : "agendar",
      paciente_id: null,
      nome_paciente: nomeLimpo,
      telefone: parsed.telefone ?? null,
      tipo_atendimento: tipo,
      dias_semana: Array.isArray(parsed.dias_semana)
        ? parsed.dias_semana
        : null,
      hora: parsed.hora ? String(parsed.hora) : null,
      duracao_minutos: duracao,
      data_inicio: dataInicio,
      semanas: parsed.semanas ?? null,
      infinito: Boolean(parsed.infinito),
      recorrente,
      observacoes: obs,
    };
    await supabase.from("telegram_pendencias").upsert({
      chat_id: chatId,
      tipo: "selecionar_paciente",
      payload: pendenteSelecao,
      criado_em: new Date().toISOString(),
    });
    await enviarTelegram(chatId, "Qual paciente você quis dizer?", {
      inline_keyboard: existentes.map((p) => [
        {
          text: formatarNomeProprio(p.nome_completo),
          callback_data: `pac:${p.id}`,
        },
      ]),
    });
    return;
  }

  const pacienteExistente =
    existentes.length === 1 && parsed.acao !== "cadastrar"
      ? existentes[0]
      : null;
  const valorInformado =
    typeof parsed.valor_sessao === "number" && parsed.valor_sessao > 0
      ? parsed.valor_sessao
      : null;
  const valorSalvo =
    pacienteExistente &&
    typeof pacienteExistente.valor_sessao === "number" &&
    pacienteExistente.valor_sessao > 0
      ? Number(pacienteExistente.valor_sessao)
      : null;

  const valorFinal = valorInformado ?? valorSalvo;

  const payload: PayloadPendente = {
    acao:
      parsed.acao === "cadastrar" || parsed.acao === "cadastrar_e_agendar"
        ? parsed.acao
        : "agendar",
    paciente_id: pacienteExistente ? pacienteExistente.id : null,
    nome_paciente: pacienteExistente
      ? formatarNomeProprio(pacienteExistente.nome_completo)
      : nomeLimpo,
    telefone: parsed.telefone ?? null,
    tipo_atendimento: tipo,
    dias_semana: Array.isArray(parsed.dias_semana) ? parsed.dias_semana : null,
    hora: parsed.hora ? String(parsed.hora) : null,
    duracao_minutos: duracao,
    data_inicio: dataInicio,
    semanas: parsed.semanas ?? null,
    infinito: Boolean(parsed.infinito),
    recorrente,
    observacoes: obs,
  };

  if (valorFinal === null) {
    await supabase.from("telegram_pendencias").upsert({
      chat_id: chatId,
      tipo: "valor_sessao",
      payload,
      criado_em: new Date().toISOString(),
    });
    await enviarTelegram(
      chatId,
      `💵 Qual o valor da sessão para ${payload.nome_paciente}?`,
      {
        inline_keyboard: [
          [
            { text: "R$ 60", callback_data: "val:60" },
            { text: "R$ 80", callback_data: "val:80" },
            { text: "R$ 100", callback_data: "val:100" },
          ],
          [{ text: "❌ Cancelar", callback_data: "val:cancel" }],
        ],
      }
    );
    return;
  }

  await concluirCadastroEAgendamento(chatId, payload, valorFinal);
}

// ---------- Entrypoint ----------

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("OK", { status: 200 });

  try {
    const update = await req.json();

    if (update?.cron === "renovar_recorrencias") {
      const { data: recs } = await supabase
        .from("recorrencias")
        .select("*")
        .eq("ativa", true);
      let totalCriados = 0;
      for (const r of recs ?? []) {
        const inicio = r.ultima_geracao_ate
          ? addDays(r.ultima_geracao_ate, 1)
          : hojeBR().isoDate;
        const res = await gerarSessoesRecorrencia(
          r.id,
          r.paciente_id,
          r.dias_semana,
          String(r.hora_local).slice(0, 5),
          r.duracao_minutos,
          r.tipo_atendimento,
          r.observacoes,
          inicio,
          r.data_fim,
          2
        );
        totalCriados += res.inseridos;
      }
      return new Response(JSON.stringify({ ok: true, totalCriados }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (update?.cron === "resumo_manha") {
      const hoje = hojeBR().isoDate;
      for (const chatId of CHATS_AUTORIZADOS) {
        await enviarAgendaDia(chatId, hoje, "☀️ Bom dia! Agenda");
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (update?.cron === "fechamento_mes") {
      const ref = `${hojeBR().mes}/${hojeBR().ano}`;
      for (const chatId of CHATS_AUTORIZADOS) {
        await enviarResumoMes(chatId, ref);
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (update.callback_query) {
      const cq = update.callback_query;
      const chatId: number = cq.message?.chat?.id;
      const messageId: number | undefined = cq.message?.message_id;
      const dataStr: string = cq.data ?? "";

      if (!CHATS_AUTORIZADOS.has(chatId)) {
        await responderCallback(cq.id, "Não autorizado");
        return new Response("OK", { status: 200 });
      }

      if (dataStr === "undo") {
        const msgUndo = await desfazerUltimaAcao(chatId);
        await responderCallback(cq.id, "Desfeito");
        await removerBotoesMensagem(chatId, messageId);
        await enviarTelegram(chatId, msgUndo);
        return new Response("OK", { status: 200 });
      }

      if (dataStr === "conf_voz:sim" || dataStr === "conf_voz:nao") {
        const { data: pend } = await supabase
          .from("telegram_pendencias")
          .select("payload")
          .eq("chat_id", chatId)
          .eq("tipo", "confirmar_acao")
          .maybeSingle();
        await supabase
          .from("telegram_pendencias")
          .delete()
          .eq("chat_id", chatId);

        if (dataStr === "conf_voz:nao" || !pend) {
          await responderCallback(cq.id, "Cancelado");
          await editarMensagemTelegram(
            chatId,
            messageId,
            "🗑️ Comando de voz descartado."
          );
          return new Response("OK", { status: 200 });
        }

        const textoConfirmado = String(
          (pend.payload as { texto?: string })?.texto ?? ""
        ).trim();
        await responderCallback(cq.id, "Executando...");
        await editarMensagemTelegram(
          chatId,
          messageId,
          `✅ Confirmado: "${textoConfirmado}"`
        );
        if (textoConfirmado) {
          await processarTexto(chatId, textoConfirmado);
        }
        return new Response("OK", { status: 200 });
      }

      if (dataStr.startsWith("val:")) {
        const v = dataStr.slice(4);
        const { data: pend } = await supabase
          .from("telegram_pendencias")
          .select("payload")
          .eq("chat_id", chatId)
          .maybeSingle();
        await supabase.from("telegram_pendencias").delete().eq("chat_id", chatId);

        if (v === "cancel" || !pend) {
          await responderCallback(cq.id, "Cancelado");
          await editarMensagemTelegram(
            chatId,
            messageId,
            "🗑️ Pendência cancelada."
          );
          return new Response("OK", { status: 200 });
        }
        await responderCallback(cq.id, `R$ ${v}`);
        await removerBotoesMensagem(chatId, messageId);
        await concluirCadastroEAgendamento(
          chatId,
          pend.payload as PayloadPendente,
          Number(v)
        );
        return new Response("OK", { status: 200 });
      }

      if (dataStr.startsWith("pac:")) {
        const pacId = dataStr.slice(4);
        const { data: pend } = await supabase
          .from("telegram_pendencias")
          .select("payload")
          .eq("chat_id", chatId)
          .maybeSingle();
        const { data: pac } = await supabase
          .from("pacientes")
          .select("id, nome_completo, valor_sessao")
          .eq("id", pacId)
          .maybeSingle();
        await supabase.from("telegram_pendencias").delete().eq("chat_id", chatId);

        if (pend && pac) {
          const pld = pend.payload as PayloadPendente;
          pld.paciente_id = pac.id;
          pld.nome_paciente = formatarNomeProprio(pac.nome_completo);
          const valor = Number(pac.valor_sessao ?? 0);
          await responderCallback(cq.id, pld.nome_paciente);
          await editarMensagemTelegram(
            chatId,
            messageId,
            `👤 Selecionado: ${pld.nome_paciente}`
          );
          if (valor > 0) {
            await concluirCadastroEAgendamento(chatId, pld, valor);
          } else {
            await supabase.from("telegram_pendencias").upsert({
              chat_id: chatId,
              tipo: "valor_sessao",
              payload: pld,
              criado_em: new Date().toISOString(),
            });
            await enviarTelegram(
              chatId,
              `💵 Qual o valor da sessão para ${pld.nome_paciente}?`
            );
          }
        }
        return new Response("OK", { status: 200 });
      }

      if (dataStr.startsWith("info:")) {
        const pacId = dataStr.slice(5);
        await responderCallback(cq.id);
        await removerBotoesMensagem(chatId, messageId);
        await enviarInfoPaciente(chatId, pacId);
        return new Response("OK", { status: 200 });
      }

      if (dataStr.startsWith("canc:")) {
        const id = dataStr.slice(5);
        const { data: alvo } = await supabase
          .from("atendimentos")
          .select("*")
          .eq("id", id)
          .maybeSingle();
        if (alvo) {
          await registrarHistorico(chatId, {
            acao: "cancelamento",
            atendimentos: [alvo as AtendimentoRow],
          });
          await supabase.from("atendimentos").delete().eq("id", id);
        }
        await responderCallback(cq.id, "Cancelado");
        await removerBotoesMensagem(chatId, messageId);
        await enviarTelegram(
          chatId,
          `🗑️ Atendimento de ${formatHoraBR(
            alvo?.data_hora ?? new Date().toISOString()
          )} cancelado.`,
          { inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: "undo" }]] }
        );
        return new Response("OK", { status: 200 });
      }

      if (dataStr.startsWith("reag1d:")) {
        const id = dataStr.slice(7);
        const { data: alvo } = await supabase
          .from("atendimentos")
          .select("*")
          .eq("id", id)
          .maybeSingle();
        if (!alvo) {
          await responderCallback(cq.id, "Não encontrado");
          return new Response("OK", { status: 200 });
        }
        const novaData = addDays(alvo.data_hora.slice(0, 10), 1);
        const hora = formatHoraBR(alvo.data_hora);
        const novoIso = `${novaData}T${hora}:00${OFFSET}`;
        const conflito = await verificarConflito(
          novoIso,
          alvo.duracao_minutos ?? 50,
          alvo.id
        );
        if (conflito) {
          await responderCallback(cq.id, "Conflito");
          await enviarTelegram(
            chatId,
            `⚠️ Conflito ao mover para +1d: ${conflito}`
          );
          return new Response("OK", { status: 200 });
        }
        await registrarHistorico(chatId, {
          acao: "reagendamento",
          atendimento_id: alvo.id,
          data_hora_anterior: alvo.data_hora,
          status_anterior: alvo.status,
        });
        await supabase
          .from("atendimentos")
          .update({ data_hora: novoIso, status: "reagendado" })
          .eq("id", id);
        await responderCallback(cq.id, "Movido +1 dia");
        await removerBotoesMensagem(chatId, messageId);
        await enviarTelegram(
          chatId,
          `🔄 Movido para ${formatDateBR(novaData)} às ${hora}.`,
          { inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: "undo" }]] }
        );
        return new Response("OK", { status: 200 });
      }

      return new Response("OK", { status: 200 });
    }

    const msg = update.message;
    if (!msg) return new Response("OK", { status: 200 });

    const chatId: number = msg.chat.id;
    if (!CHATS_AUTORIZADOS.has(chatId)) {
      await enviarTelegram(chatId, `⛔ Não autorizado. Seu ID: ${chatId}`);
      return new Response("OK", { status: 200 });
    }

    if (typeof update.update_id === "number") {
      const { error: dupErr } = await supabase
        .from("telegram_updates")
        .insert({ update_id: update.update_id });
      if (dupErr) return new Response("OK", { status: 200 });
      executarEmBackground(limparUpdatesAntigos());
    }

    let text = msg.text?.trim() ?? "";
    const audioObj = msg.voice ?? msg.audio;
    const veioPorVoz = !text && Boolean(audioObj?.file_id);

    if (veioPorVoz) {
      const processarVoz = async () => {
        const transcricao = await transcreverAudioGemini(
          audioObj.file_id,
          audioObj.mime_type
        );
        if (!transcricao) {
          await enviarTelegram(
            chatId,
            "⚠️ Não consegui transcrever o áudio. Tente novamente ou envie por texto."
          );
          return;
        }

        if (acaoVozEhSensivel(transcricao)) {
          await supabase.from("telegram_pendencias").upsert({
            chat_id: chatId,
            tipo: "confirmar_acao",
            payload: { texto: transcricao },
            criado_em: new Date().toISOString(),
          });
          await enviarTelegram(
            chatId,
            `🎙️ Entendi:\n"${transcricao}"\n\nConfirmar esta ação?`,
            {
              inline_keyboard: [
                [
                  { text: "✅ Confirmar", callback_data: "conf_voz:sim" },
                  { text: "❌ Cancelar", callback_data: "conf_voz:nao" },
                ],
              ],
            }
          );
          return;
        }

        await enviarTelegram(chatId, `🎙️ Entendi: "${transcricao}"`);
        await processarTexto(chatId, transcricao);
      };

      executarEmBackground(processarVoz());
      return new Response("OK", { status: 200 });
    }

    if (!text) return new Response("OK", { status: 200 });
    await processarTexto(chatId, text);
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("Erro no webhook:", err);
    return new Response("OK", { status: 200 });
  }
});
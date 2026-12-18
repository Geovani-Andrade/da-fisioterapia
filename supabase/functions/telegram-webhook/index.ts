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

async function enviarTelegram(chatId: number, text: string) {
  if (!TELEGRAM_BOT_TOKEN) return;
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(4000),
    });
  } catch (err) {
    console.error("Erro ao enviar para o Telegram:", err);
  }
}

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
  const apenasNumero = limpo.match(/^(?:r\$)?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:reais|r\$)?$/i);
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

  if (/(segunda\s*(a|ate)\s*sexta|seg\s*(a|ate)\s*sex|todos os dias uteis)/.test(t)) {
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
  const m2 = t.match(/\b(?:as|a|hora|horas|h)\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:horas|hora|h)\b/);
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
  return null;
}

function pareceRecorrenciaExplicita(texto: string, temDataPontual: boolean): boolean {
  const t = normalizarTexto(texto);
  if (/\b(todo|toda|todos|todas|semanal|recorrente|por\s+\d+\s+semanas?|todo\s+dia|todos\s+os\s+dias)\b/.test(t)) {
    return true;
  }
  if (/\b(segunda\s*(a|ate)\s*sexta|seg\s*(a|ate)\s*sex|todos os dias uteis)\b/.test(t)) {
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

  const telMatch = texto.match(/(?:telefone|fone|tel|zap|whats)\s*:?\s*([\d\s()-]{8,})/i);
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
    acao: temCadastrar && temAgendar ? "cadastrar_e_agendar" : temCadastrar ? "cadastrar" : "agendar",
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

async function buscarPacientesPorNome(nome: string) {
  const termo = nome.trim();
  const { data } = await supabase
    .from("pacientes")
    .select("id, nome_completo, telefone, valor_sessao, tipo_atendimento, observacoes")
    .ilike("nome_completo", `%${termo}%`)
    .limit(5);
  return data ?? [];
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
      return `conflito com ${(a as any).pacientes?.nome_completo ?? "outro paciente"} às ${formatHoraBR(a.data_hora)}`;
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
  const conflitos: string[] = [];
  let cursor = dataInicio;

  while (cursor <= limite) {
    if (diasSemana.includes(diaSemanaISO(cursor))) {
      const iso = `${cursor}T${horaLocal}:00${OFFSET}`;
      const conflito = await verificarConflito(iso, duracaoMin);
      if (conflito) {
        conflitos.push(`${formatDateBR(cursor)} ${horaLocal} (${conflito})`);
      } else {
        const { error } = await supabase.from("atendimentos").insert({
          paciente_id: pacienteId,
          data_hora: iso,
          duracao_minutos: duracaoMin,
          tipo_atendimento: tipoAtendimento,
          observacoes,
          status: "agendado",
        });
        if (!error) inseridos++;
      }
    }
    cursor = addDays(cursor, 1);
  }

  await supabase
    .from("recorrencias")
    .update({ ultima_geracao_ate: limite })
    .eq("id", recorrenciaId);

  return { inseridos, conflitos, ate: limite };
}

async function interpretarComGemini(texto: string) {
  if (!GEMINI_API_KEY) {
    console.log("GEMINI_API_KEY vazia, usando parser local.");
    return null;
  }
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
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) {
      const errBody = await res.text();
      console.error("Erro Gemini:", res.status, errBody);
      return null;
    }
    const raw = (await res.json()).candidates?.[0]?.content?.parts?.[0]?.text;
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.error("Timeout/erro no Gemini:", err);
    return null;
  }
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
      `✅ Paciente cadastrado: ${nomeOficial} (Valor: R$ ${valorSessao.toFixed(2)}).`
    );
    return;
  }

  if (!payload.hora) {
    await enviarTelegram(
      chatId,
      `✅ ${nomeOficial} salvo com valor R$ ${valorSessao.toFixed(2)}. Informe um horário (ex.: 14:00) para agendar.`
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
        `⚠️ Conflito ao agendar ${nomeOficial} em ${formatDateBR(dataInicio)} às ${horaLocal}: ${conflito}.`
      );
      return;
    }

    const { error: insErr } = await supabase.from("atendimentos").insert({
      paciente_id: pacienteId,
      data_hora: iso,
      duracao_minutos: payload.duracao_minutos,
      tipo_atendimento: payload.tipo_atendimento,
      observacoes: payload.observacoes,
      status: "agendado",
    });

    if (insErr) {
      await enviarTelegram(chatId, `❌ Erro ao agendar: ${insErr.message}`);
      return;
    }

    let resp =
      `✅ Agendado (pontual): ${nomeOficial}\n` +
      `Data: ${formatDateBR(dataInicio)} às ${horaLocal}\n` +
      `Valor: R$ ${valorSessao.toFixed(2)}`;
    if (payload.observacoes) resp += `\nObs: ${payload.observacoes}`;
    await enviarTelegram(chatId, resp);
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
    : { inseridos: 0, conflitos: [], ate: dataInicio };

  let resp =
    `✅ Agendado (recorrência): ${nomeOficial} (${horaLocal})\n` +
    `Valor: R$ ${valorSessao.toFixed(2)}\n` +
    `Sessões criadas: ${resumoRec.inseridos} (até ${formatDateBR(resumoRec.ate)})\n` +
    `Recorrência: ${dataFim ? `até ${formatDateBR(dataFim)}` : "infinita (renovação semanal)"}`;
  if (payload.observacoes) resp += `\nObs: ${payload.observacoes}`;
  if (resumoRec.conflitos.length > 0) {
    resp += `\n⚠️ Conflitos: ${resumoRec.conflitos.slice(0, 5).join("; ")}`;
  }

  await enviarTelegram(chatId, resp);
}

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

    const msg = update.message;
    if (!msg?.text) return new Response("OK", { status: 200 });

    const chatId: number = msg.chat.id;
    const text: string = msg.text.trim();

    if (!CHATS_AUTORIZADOS.has(chatId)) {
      await enviarTelegram(chatId, `⛔ Não autorizado. Seu ID: ${chatId}`);
      return new Response("OK", { status: 200 });
    }

    if (typeof update.update_id === "number") {
      const { error: dupErr } = await supabase
        .from("telegram_updates")
        .insert({ update_id: update.update_id });
      if (dupErr) return new Response("OK", { status: 200 });
    }

    // Verifica se há pendência aguardando valor da sessão
    const { data: pendencia } = await supabase
      .from("telegram_pendencias")
      .select("chat_id, tipo, payload")
      .eq("chat_id", chatId)
      .maybeSingle();

    if (pendencia && pendencia.tipo === "valor_sessao") {
      if (/^(cancelar|descartar)$/i.test(text)) {
        await supabase.from("telegram_pendencias").delete().eq("chat_id", chatId);
        await enviarTelegram(chatId, "🗑️ Pendência cancelada.");
        return new Response("OK", { status: 200 });
      }

      const valorInformado = extrairValorIsolado(text);
      if (valorInformado === null) {
        const nomePend = formatarNomeProprio(
          (pendencia.payload as PayloadPendente)?.nome_paciente ?? "paciente"
        );
        await enviarTelegram(
          chatId,
          `💵 Ainda preciso do valor da sessão para ${nomePend} (ex.: 60 ou 85,50). Ou envie "cancelar" para descartar.`
        );
        return new Response("OK", { status: 200 });
      }

      await supabase.from("telegram_pendencias").delete().eq("chat_id", chatId);
      await concluirCadastroEAgendamento(
        chatId,
        pendencia.payload as PayloadPendente,
        valorInformado
      );
      return new Response("OK", { status: 200 });
    }

    if (/^(\/start|ajuda|help)$/i.test(text)) {
      await enviarTelegram(
        chatId,
        "🩺 DA Fisioterapia — Bot ativo\n\n" +
          "• listar [DD/MM]\n" +
          "• cancelar <nome> <DD/MM> [HH:MM]\n" +
          "• alta <nome>\n" +
          "• bloquear <DD/MM> <HH:MM> ate <HH:MM> [motivo]\n" +
          "• feriado <DD/MM> [motivo]\n" +
          "• resumo [MM/AAAA]\n" +
          "• reagende <nome> de <hoje|amanha|DD/MM> [HH:MM] para <hoje|amanha|DD/MM> [HH:MM]\n" +
          "• agende <nome> para hoje as 16 (pontual)\n" +
          "• cadasta ana maria braga e agenda-la para todas as quintas as 14 valor 60 obs fratura de femur"
      );
      return new Response("OK", { status: 200 });
    }

    // Reagendamento pontual
    const mReag = text.match(
      /^(?:reagend\w*|remarc\w*)\s+(?:dona\s+|seu\s+)?(.+?)\s+(?:de|do|da)\s+(hoje|amanh[aã]|depois de amanh[aã]|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:as|às|a)?\s*(\d{1,2}(?::\d{2})?))?\s+(?:para|pro|pra)\s+(hoje|amanh[aã]|depois de amanh[aã]|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(?:as|às|a)?\s*(\d{1,2}(?::\d{2})?))?$/i
    );
    if (mReag) {
      const nomeBusca = mReag[1].replace(/^(?:a|o)\s+/i, "").trim();
      const matches = await buscarPacientesPorNome(nomeBusca);
      if (matches.length === 0) {
        await enviarTelegram(chatId, `⚠️ Não encontrei paciente com "${nomeBusca}".`);
        return new Response("OK", { status: 200 });
      }
      if (matches.length > 1) {
        await enviarTelegram(
          chatId,
          `⚠️ Encontrei mais de um paciente: ${matches.map((p) => formatarNomeProprio(p.nome_completo)).join(", ")}. Informe o nome completo.`
        );
        return new Response("OK", { status: 200 });
      }

      const paciente = matches[0];
      const nomeOficial = formatarNomeProprio(paciente.nome_completo);
      const dataOrigem = resolverReferenciaData(mReag[2]) ?? hojeBR().isoDate;
      const dataDestino = resolverReferenciaData(mReag[4]) ?? dataOrigem;

      const { data: atendimentosDia } = await supabase
        .from("atendimentos")
        .select("id, data_hora, duracao_minutos, tipo_atendimento, observacoes, status")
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
          `⚠️ Não encontrei atendimento ativo para ${nomeOficial} em ${formatDateBR(dataOrigem)}${mReag[3] ? ` às ${mReag[3]}` : ""}.`
        );
        return new Response("OK", { status: 200 });
      }

      const horaDestino =
        extrairHora(mReag[5] ?? "") ?? formatHoraBR(alvo.data_hora);
      const duracao = alvo.duracao_minutos ?? 50;
      const novoIso = `${dataDestino}T${horaDestino}:00${OFFSET}`;

      const conflito = await verificarConflito(novoIso, duracao, alvo.id);
      if (conflito) {
        await enviarTelegram(
          chatId,
          `⚠️ Não foi possível reagendar ${nomeOficial} para ${formatDateBR(dataDestino)} às ${horaDestino}: ${conflito}.`
        );
        return new Response("OK", { status: 200 });
      }

      const { error: updErr } = await supabase
        .from("atendimentos")
        .update({ data_hora: novoIso, status: "reagendado" })
        .eq("id", alvo.id);

      if (updErr) {
        await enviarTelegram(chatId, `❌ Erro ao reagendar: ${updErr.message}`);
        return new Response("OK", { status: 200 });
      }

      await enviarTelegram(
        chatId,
        `🔄 Reagendado (pontual): ${nomeOficial}\n` +
          `De: ${formatDateBR(dataOrigem)} às ${formatHoraBR(alvo.data_hora)}\n` +
          `Para: ${formatDateBR(dataDestino)} às ${horaDestino}`
      );
      return new Response("OK", { status: 200 });
    }

    const mListar = text.match(/^(?:listar|agenda)(?:\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?))?$/i);
    if (mListar) {
      const isoDate = parseDataBR(mListar[1]);
      const { data } = await supabase
        .from("atendimentos")
        .select("data_hora, tipo_atendimento, status, pacientes(nome_completo)")
        .neq("status", "cancelado")
        .gte("data_hora", `${isoDate}T00:00:00${OFFSET}`)
        .lte("data_hora", `${isoDate}T23:59:59${OFFSET}`)
        .order("data_hora", { ascending: true });

      if (!data || data.length === 0) {
        await enviarTelegram(chatId, `📅 Sem atendimentos em ${formatDateBR(isoDate)}.`);
        return new Response("OK", { status: 200 });
      }
      const linhas = data.map(
        (a: any) =>
          `• ${formatHoraBR(a.data_hora)} — ${
            a.pacientes?.nome_completo ? formatarNomeProprio(a.pacientes.nome_completo) : "Paciente"
          } (${a.tipo_atendimento})`
      );
      await enviarTelegram(chatId, `📅 Agenda ${formatDateBR(isoDate)}:\n${linhas.join("\n")}`);
      return new Response("OK", { status: 200 });
    }

    const mAlta = text.match(/^(?:alta|encerrar)\s+(.+)$/i);
    if (mAlta) {
      const matches = await buscarPacientesPorNome(mAlta[1]);
      if (matches.length !== 1) {
        await enviarTelegram(chatId, `⚠️ Encontrei ${matches.length} paciente(s) para "${mAlta[1]}".`);
        return new Response("OK", { status: 200 });
      }
      const p = matches[0];
      const nomeFmt = formatarNomeProprio(p.nome_completo);
      await supabase.from("recorrencias").update({ ativa: false }).eq("paciente_id", p.id);
      const { data: apagados } = await supabase
        .from("atendimentos")
        .delete()
        .eq("paciente_id", p.id)
        .gte("data_hora", new Date().toISOString())
        .select("id");
      await enviarTelegram(
        chatId,
        `🏁 Alta registrada para ${nomeFmt}. Recorrência pausada e ${apagados?.length ?? 0} sessão(ões) futura(s) removida(s).`
      );
      return new Response("OK", { status: 200 });
    }

    const mFeriado = text.match(/^feriado\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(.+))?$/i);
    if (mFeriado) {
      const isoDate = parseDataBR(mFeriado[1]);
      await supabase.from("horarios_bloqueados").insert({
        data_inicio: `${isoDate}T00:00:00${OFFSET}`,
        data_fim: `${isoDate}T23:59:59${OFFSET}`,
        motivo: mFeriado[2]?.trim() ?? "Feriado",
        dia_inteiro: true,
      });
      await enviarTelegram(chatId, `🚫 Feriado salvo em ${formatDateBR(isoDate)}.`);
      return new Response("OK", { status: 200 });
    }

    const mBloq = text.match(/^bloquear\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(\d{1,2}:\d{2})\s+(?:ate|até|a)\s+(\d{1,2}:\d{2})(?:\s+(.+))?$/i);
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
      await enviarTelegram(chatId, `🔒 Bloqueado ${formatDateBR(isoDate)} das ${h1} às ${h2}.`);
      return new Response("OK", { status: 200 });
    }

    const mCanc = text.match(/^cancelar\s+(.+?)\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(\d{1,2}:\d{2}))?$/i);
    if (mCanc) {
      const matches = await buscarPacientesPorNome(mCanc[1]);
      if (matches.length !== 1) {
        await enviarTelegram(chatId, `⚠️ Encontrei ${matches.length} paciente(s) para "${mCanc[1]}".`);
        return new Response("OK", { status: 200 });
      }
      const p = matches[0];
      const nomeFmt = formatarNomeProprio(p.nome_completo);
      const isoDate = parseDataBR(mCanc[2]);
      let q = supabase.from("atendimentos").delete().eq("paciente_id", p.id);
      if (mCanc[3]) {
        q = q.eq("data_hora", `${isoDate}T${mCanc[3].padStart(5, "0")}:00${OFFSET}`);
      } else {
        q = q.gte("data_hora", `${isoDate}T00:00:00${OFFSET}`).lte("data_hora", `${isoDate}T23:59:59${OFFSET}`);
      }
      const { data: rem } = await q.select("id");
      await enviarTelegram(chatId, `🗑️ ${rem?.length ?? 0} atendimento(s) cancelado(s) para ${nomeFmt}.`);
      return new Response("OK", { status: 200 });
    }

    const mResumo = text.match(/^resumo(?:\s+(\d{2}\/\d{4}))?$/i);
    if (mResumo) {
      const ref = mResumo[1] ?? `${hojeBR().mes}/${hojeBR().ano}`;
      const [mm, aa] = ref.split("/");
      const { data } = await supabase
        .from("atendimentos")
        .select("status, pacientes(valor_sessao)")
        .gte("data_hora", `${aa}-${mm}-01T00:00:00${OFFSET}`)
        .lte("data_hora", `${aa}-${mm}-31T23:59:59${OFFSET}`);

      let total = 0;
      let qtd = 0;
      for (const item of data ?? []) {
        if (item.status !== "cancelado") {
          qtd++;
          total += Number((item as any).pacientes?.valor_sessao ?? 0);
        }
      }
      await enviarTelegram(chatId, `💰 Resumo ${ref}\nSessões ativas: ${qtd}\nPrevisto: R$ ${total.toFixed(2)}`);
      return new Response("OK", { status: 200 });
    }

    const parsed = (await interpretarComGemini(text)) ?? parserLocalSemIA(text);
    const nomeLimpo = parsed?.nome_paciente
      ? formatarNomeProprio(String(parsed.nome_paciente))
      : null;
    if (!parsed || !nomeLimpo) {
      await enviarTelegram(chatId, "🤔 Não entendi o nome/comando. Envie /start para exemplos.");
      return new Response("OK", { status: 200 });
    }

    const tipo: "clinica" | "domiciliar" =
      parsed.tipo_atendimento === "domiciliar" ? "domiciliar" : "clinica";
    const duracao = parsed.duracao_minutos ?? 50;
    const obs = parsed.observacoes ?? null;
    const existentes = await buscarPacientesPorNome(nomeLimpo);

    if (existentes.length > 1) {
      await enviarTelegram(
        chatId,
        `⚠️ Encontrei mais de um paciente com "${nomeLimpo}": ${existentes.map((p) => formatarNomeProprio(p.nome_completo)).join(", ")}. Informe o nome completo.`
      );
      return new Response("OK", { status: 200 });
    }

    const pacienteExistente =
      existentes.length === 1 && parsed.acao !== "cadastrar" ? existentes[0] : null;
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

    const dataInicio = parsed.data_inicio ?? hojeBR().isoDate;
    const temDataPontual =
      parsed.data_inicio != null || /\b(hoje|amanha)\b/.test(normalizarTexto(text));
    const recorrente =
      typeof parsed.recorrente === "boolean"
        ? parsed.recorrente
        : pareceRecorrenciaExplicita(text, temDataPontual);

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
        `💵 Qual o valor da sessão para ${payload.nome_paciente}? (Envie só o valor, ex.: 60)`
      );
      return new Response("OK", { status: 200 });
    }

    await concluirCadastroEAgendamento(chatId, payload, valorFinal);
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("Erro no webhook:", err);
    return new Response("OK", { status: 200 });
  }
});
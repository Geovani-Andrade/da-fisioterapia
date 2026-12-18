import { createClient } from "npm:@supabase/supabase-js@2";

const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const CHATS_AUTORIZADOS = new Set<number>([342900160]);
const TZ = "America/Sao_Paulo";
const OFFSET = "-03:00";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

async function enviarTelegram(chatId: number, text: string) {
  if (!TELEGRAM_BOT_TOKEN) return;
  await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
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
  return new Date(`${isoDate}T12:00:00${OFFSET}`).getDay(); // 0=Dom..6=Sab
}

async function buscarPacientesPorNome(nome: string) {
  const { data } = await supabase
    .from("pacientes")
    .select("id, nome_completo, telefone, valor_sessao, tipo_atendimento, observacoes")
    .ilike("nome_completo", `%${nome.trim()}%`)
    .limit(5);
  return data ?? [];
}

async function verificarConflito(
  inicioIso: string,
  duracaoMin: number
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
      ? `feriado/bloqueio do dia (${b.motivo ?? "sem motivo"})`
      : `bloqueio de horário (${b.motivo ?? "indisponível"})`;
  }

  const janelaBuscaInicio = new Date(inicioMs - 4 * 3600_000).toISOString();
  const janelaBuscaFim = new Date(fimMs + 4 * 3600_000).toISOString();

  const { data: agendas } = await supabase
    .from("atendimentos")
    .select("data_hora, duracao_minutos, status, pacientes(nome_completo)")
    .neq("status", "cancelado")
    .gte("data_hora", janelaBuscaInicio)
    .lte("data_hora", janelaBuscaFim);

  for (const a of agendas ?? []) {
    const aIni = new Date(a.data_hora).getTime();
    const aFim = aIni + (a.duracao_minutos ?? 50) * 60_000;
    if (inicioMs < aFim && fimMs > aIni) {
      const nome = (a as any).pacientes?.nome_completo ?? "outro paciente";
      return `conflito com ${nome} às ${formatHoraBR(a.data_hora)}`;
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
  const limite = dataFim
    ? dataFim < addDays(hojeBR().isoDate, semanasAFrente * 7)
      ? dataFim
      : addDays(hojeBR().isoDate, semanasAFrente * 7)
    : addDays(hojeBR().isoDate, semanasAFrente * 7);

  let inseridos = 0;
  let conflitos: string[] = [];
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
  if (!GEMINI_API_KEY) return null;

  const prompt = `Extraia a intenção da mensagem de uma clínica de fisioterapia e responda APENAS JSON válido (sem markdown):
{
  "acao": "cadastrar" | "agendar" | "cadastrar_e_agendar" | "desconhecido",
  "nome_paciente": string | null,
  "telefone": string | null,
  "valor_sessao": number | null,
  "tipo_atendimento": "clinica" | "domiciliar" | null,
  "dias_semana": number[] | null,
  "hora": string | null,
  "duracao_minutos": number | null,
  "data_inicio": string | null,
  "semanas": number | null,
  "infinito": boolean,
  "observacoes": string | null,
  "pergunta_faltante": string | null
}
Regras: dias_semana usa 0=Dom, 1=Seg, 2=Ter, 3=Qua, 4=Qui, 5=Sex, 6=Sab. "segunda a sexta"=[1,2,3,4,5]. "segunda a quinta e no sábado"=[1,2,3,4,6]. Se pedir agendamento sem hora e houver recorrencia/agendamento, preencha pergunta_faltante. Data de hoje: ${hojeBR().isoDate}.
Mensagem: """${texto}"""`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
      }),
    }
  );

  if (!res.ok) return null;
  const json = await res.json();
  const raw = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("OK", { status: 200 });

  try {
    const update = await req.json();

    // Renovação semanal acionada por cron/HTTP externo com header opcional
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

    // Idempotência (anti-duplicidade)
    if (typeof update.update_id === "number") {
      const { error: dupErr } = await supabase
        .from("telegram_updates")
        .insert({ update_id: update.update_id });
      if (dupErr) return new Response("OK", { status: 200 });
    }

    if (/^(\/start|ajuda|help)$/i.test(text)) {
      await enviarTelegram(
        chatId,
        "🩺 DA Fisioterapia — Comandos\n\n" +
          "Diretos:\n" +
          "• listar [DD/MM]\n" +
          "• cancelar <nome> <DD/MM> [HH:MM]\n" +
          "• alta <nome> (encerra recorrência e apaga futuros)\n" +
          "• bloquear <DD/MM> <HH:MM> ate <HH:MM> [motivo]\n" +
          "• feriado <DD/MM> [motivo]\n" +
          "• resumo [MM/AAAA]\n\n" +
          "Texto livre (IA gratuita):\n" +
          "• Ex.: cadasta ana maria braga e agenda-la para todas as quintas as 14 valor 60 obs fratura de femur"
      );
      return new Response("OK", { status: 200 });
    }

    // 1. LISTAR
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
        (a: any) => `• ${formatHoraBR(a.data_hora)} — ${a.pacientes?.nome_completo ?? "Paciente"} (${a.tipo_atendimento})`
      );
      await enviarTelegram(chatId, `📅 Agenda ${formatDateBR(isoDate)}:\n${linhas.join("\n")}`);
      return new Response("OK", { status: 200 });
    }

    // 2. ALTA / ENCERRAR RECORRÊNCIA
    const mAlta = text.match(/^(?:alta|encerrar)\s+(.+)$/i);
    if (mAlta) {
      const matches = await buscarPacientesPorNome(mAlta[1]);
      if (matches.length === 0) {
        await enviarTelegram(chatId, `❌ Paciente "${mAlta[1]}" não encontrado.`);
        return new Response("OK", { status: 200 });
      }
      if (matches.length > 1) {
        await enviarTelegram(
          chatId,
          `⚠️ Mais de um paciente encontrado: ${matches.map((p) => p.nome_completo).join(", ")}. Especifique o nome.`
        );
        return new Response("OK", { status: 200 });
      }
      const p = matches[0];
      await supabase.from("recorrencias").update({ ativa: false }).eq("paciente_id", p.id);
      const agoraIso = new Date().toISOString();
      const { data: apagados } = await supabase
        .from("atendimentos")
        .delete()
        .eq("paciente_id", p.id)
        .gte("data_hora", agoraIso)
        .select("id");

      await enviarTelegram(
        chatId,
        `🏁 Alta registrada para ${p.nome_completo}.\nRecorrência desativada e ${apagados?.length ?? 0} atendimento(s) futuro(s) removido(s). Histórico mantido.`
      );
      return new Response("OK", { status: 200 });
    }

    // 3. FERIADO / BLOQUEAR
    const mFeriado = text.match(/^feriado\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(.+))?$/i);
    if (mFeriado) {
      const isoDate = parseDataBR(mFeriado[1]);
      await supabase.from("horarios_bloqueados").insert({
        data_inicio: `${isoDate}T00:00:00${OFFSET}`,
        data_fim: `${isoDate}T23:59:59${OFFSET}`,
        motivo: mFeriado[2]?.trim() ?? "Feriado",
        dia_inteiro: true,
      });
      await enviarTelegram(chatId, `🚫 Feriado/bloqueio salvo em ${formatDateBR(isoDate)}.`);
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

    // 4. CANCELAR
    const mCanc = text.match(/^cancelar\s+(.+?)\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?:\s+(\d{1,2}:\d{2}))?$/i);
    if (mCanc) {
      const matches = await buscarPacientesPorNome(mCanc[1]);
      if (matches.length !== 1) {
        await enviarTelegram(chatId, `⚠️ Especifique o paciente (${matches.length} encontrados).`);
        return new Response("OK", { status: 200 });
      }
      const p = matches[0];
      const isoDate = parseDataBR(mCanc[2]);
      let q = supabase.from("atendimentos").delete().eq("paciente_id", p.id);
      if (mCanc[3]) {
        q = q.eq("data_hora", `${isoDate}T${mCanc[3].padStart(5, "0")}:00${OFFSET}`);
      } else {
        q = q.gte("data_hora", `${isoDate}T00:00:00${OFFSET}`).lte("data_hora", `${isoDate}T23:59:59${OFFSET}`);
      }
      const { data: rem } = await q.select("id");
      await enviarTelegram(chatId, `🗑️ ${rem?.length ?? 0} atendimento(s) cancelado(s) para ${p.nome_completo}.`);
      return new Response("OK", { status: 200 });
    }

    // 5. RESUMO FINANCEIRO SIMPLES
    const mResumo = text.match(/^resumo(?:\s+(\d{2}\/\d{4}))?$/i);
    if (mResumo) {
      const ref = mResumo[1] ?? `${hojeBR().mes}/${hojeBR().ano}`;
      const [mm, aa] = ref.split("/");
      const inicio = `${aa}-${mm}-01T00:00:00${OFFSET}`;
      const fim = `${aa}-${mm}-31T23:59:59${OFFSET}`;
      const { data } = await supabase
        .from("atendimentos")
        .select("status, pacientes(valor_sessao)")
        .gte("data_hora", inicio)
        .lte("data_hora", fim);

      let totalPrevisto = 0;
      let qtd = 0;
      for (const item of data ?? []) {
        if (item.status !== "cancelado") {
          qtd++;
          totalPrevisto += Number((item as any).pacientes?.valor_sessao ?? 0);
        }
      }
      await enviarTelegram(
        chatId,
        `💰 Resumo ${ref}\nSessões ativas: ${qtd}\nValor previsto: R$ ${totalPrevisto.toFixed(2)}`
      );
      return new Response("OK", { status: 200 });
    }

    // 6. TEXTO LIVRE VIA GEMINI
    const parsed = await interpretarComGemini(text);
    if (!parsed || parsed.acao === "desconhecido" || !parsed.nome_paciente) {
      await enviarTelegram(chatId, "🤔 Não entendi. Envie /start para ver exemplos.");
      return new Response("OK", { status: 200 });
    }

    if (parsed.pergunta_faltante) {
      await enviarTelegram(chatId, `✍️ ${parsed.pergunta_faltante}`);
      return new Response("OK", { status: 200 });
    }

    const tipo = parsed.tipo_atendimento ?? "clinica";
    const duracao = parsed.duracao_minutos ?? 50;
    const obs = parsed.observacoes ?? null;

    let pacienteId: string;
    let nomeOficial: string;

    const existentes = await buscarPacientesPorNome(parsed.nome_paciente);
    if (parsed.acao === "cadastrar" || parsed.acao === "cadastrar_e_agendar" || existentes.length === 0) {
      const { data: novo, error } = await supabase
        .from("pacientes")
        .insert({
          nome_completo: parsed.nome_paciente,
          telefone: (parsed.telefone ?? "").replace(/\D/g, ""),
          valor_sessao: parsed.valor_sessao ?? 0,
          tipo_atendimento: tipo,
          observacoes: obs,
        })
        .select("id, nome_completo")
        .single();

      if (error || !novo) {
        await enviarTelegram(chatId, `❌ Erro ao cadastrar: ${error?.message}`);
        return new Response("OK", { status: 200 });
      }
      pacienteId = novo.id;
      nomeOficial = novo.nome_completo;
    } else {
      if (existentes.length > 1) {
        await enviarTelegram(
          chatId,
          `⚠️ Encontrei mais de um paciente: ${existentes.map((p) => p.nome_completo).join(", ")}.`
        );
        return new Response("OK", { status: 200 });
      }
      pacienteId = existentes[0].id;
      nomeOficial = existentes[0].nome_completo;
    }

    if (parsed.acao === "cadastrar") {
      await enviarTelegram(chatId, `✅ Paciente cadastrado: ${nomeOficial}.`);
      return new Response("OK", { status: 200 });
    }

    if (!parsed.hora) {
      await enviarTelegram(chatId, `✅ ${nomeOficial} cadastrado. Qual horário deseja agendar?`);
      return new Response("OK", { status: 200 });
    }

    const horaLocal = String(parsed.hora).padStart(5, "0");
    const dataInicio = parsed.data_inicio ?? hojeBR().isoDate;
    const dias = Array.isArray(parsed.dias_semana) && parsed.dias_semana.length > 0
      ? parsed.dias_semana
      : [diaSemanaISO(dataInicio)];

    const dataFim =
      parsed.semanas && !parsed.infinito
        ? addDays(dataInicio, parsed.semanas * 7 - 1)
        : null;

    const { data: rec } = await supabase
      .from("recorrencias")
      .insert({
        paciente_id: pacienteId,
        dias_semana: dias,
        hora_local: horaLocal,
        duracao_minutos: duracao,
        tipo_atendimento: tipo,
        observacoes: obs,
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
          duracao,
          tipo,
          obs,
          dataInicio,
          dataFim,
          12
        )
      : { inseridos: 0, conflitos: [], ate: dataInicio };

    let resposta =
      `✅ Agendado para ${nomeOficial} (${horaLocal}, ${duracao} min)\n` +
      `Sessões criadas: ${resumoRec.inseridos} (até ${formatDateBR(resumoRec.ate)})\n` +
      `Recorrência: ${dataFim ? `até ${formatDateBR(dataFim)}` : "infinita (renovação semanal)"}`;

    if (obs) resposta += `\nObs: ${obs}`;
    if (resumoRec.conflitos.length > 0) {
      resposta += `\n⚠️ Conflitos ignorados: ${resumoRec.conflitos.slice(0, 5).join("; ")}`;
    }

    await enviarTelegram(chatId, resposta);
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("Erro no webhook:", err);
    return new Response("OK", { status: 200 });
  }
});
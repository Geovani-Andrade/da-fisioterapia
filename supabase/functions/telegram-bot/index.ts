import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ALLOWED_IDS = new Set(
  (Deno.env.get('ALLOWED_TELEGRAM_IDS') ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0),
);

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const TG_API = `https://api.telegram.org/bot${BOT_TOKEN}`;

async function tg(method: string, body: Record<string, unknown>) {
  const res = await fetch(`${TG_API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    console.error(`Telegram API ${method} falhou:`, res.status, errText);
  }
}

async function jaProcessouUpdate(updateId: number): Promise<boolean> {
  if (!Number.isFinite(updateId)) return false;

  const { data, error } = await supabase
    .from('bot_acoes_log')
    .select('id')
    .eq('acao', 'update_processado')
    .eq('referencia_id', String(updateId))
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Erro ao checar update_id:', error.message);
    return false;
  }
  return Boolean(data);
}

async function registrarLog(
  actorTelegramId: number,
  acao: string,
  referenciaId: string | null,
  payload: Record<string, unknown>,
) {
  const { error } = await supabase.from('bot_acoes_log').insert({
    actor_telegram_id: actorTelegramId,
    acao,
    referencia_id: referenciaId,
    payload,
  });
  if (error) {
    console.error('Erro ao registrar log:', error.message);
  }
}

export async function montarResumoHojeTexto(): Promise<string> {
  const agora = new Date();
  const inicioDia = new Date(
    agora.getFullYear(),
    agora.getMonth(),
    agora.getDate(),
    0,
    0,
    0,
  ).toISOString();
  const fimDia = new Date(
    agora.getFullYear(),
    agora.getMonth(),
    agora.getDate(),
    23,
    59,
    59,
  ).toISOString();

  const [{ data: sessoes, error: errSessoes }, { count: pendentesCount, error: errPend }] =
    await Promise.all([
      supabase
        .from('atendimentos')
        .select('id, data_hora, status, valor, pago, pacientes(nome_completo)')
        .gte('data_hora', inicioDia)
        .lte('data_hora', fimDia)
        .order('data_hora', { ascending: true }),
      supabase
        .from('solicitacoes_agendamento')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pendente'),
    ]);

  if (errSessoes) console.error('Erro ao buscar sessoes:', errSessoes.message);
  if (errPend) console.error('Erro ao buscar pendentes:', errPend.message);

  const lista = sessoes ?? [];
  const total = lista.filter((s) => s.status !== 'cancelado').length;
  const previstos = lista
    .filter((s) => s.status !== 'cancelado')
    .reduce((acc, s) => acc + Number(s.valor ?? 0), 0);

  return [
    'Resumo DA Fisioterapia',
    `- Sessões ativas hoje: ${total}`,
    `- Previsto: R$ ${previstos.toFixed(2)}`,
    `- Solicitações pendentes: ${pendentesCount ?? 0}`,
  ].join('\n');
}

function normalizarNomeComparacao(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

interface ResultadoAprovacaoBot {
  ok: boolean;
  mensagem: string;
  pacienteCriado?: boolean;
}

// Aprova criando o atendimento de verdade (antes o bot só mudava o status
// da solicitação e nada entrava na agenda).
async function aprovarSolicitacaoBot(
  solicitacao: Record<string, any>,
): Promise<ResultadoAprovacaoBot> {
  const inicioBloco = new Date(solicitacao.data_hora);
  inicioBloco.setMinutes(0, 0, 0);
  const fimBloco = new Date(inicioBloco.getTime() + 60 * 60 * 1000);

  // Conflito primeiro, para não cadastrar paciente à toa se não der para agendar.
  const { data: ocupantes } = await supabase
    .from('atendimentos')
    .select('id, pacientes(nome_completo)')
    .gte('data_hora', inicioBloco.toISOString())
    .lt('data_hora', fimBloco.toISOString())
    .neq('status', 'cancelado')
    .limit(1);

  if (ocupantes?.length) {
    const relacao = ocupantes[0].pacientes;
    const nomeOcupante = Array.isArray(relacao)
      ? relacao[0]?.nome_completo ?? 'outro paciente'
      : relacao?.nome_completo ?? 'outro paciente';
    const quando = inicioBloco.toLocaleString('pt-BR');
    return {
      ok: false,
      mensagem: `Não aprovei: ${quando} já está ocupado por ${nomeOcupante}. A solicitação continua pendente.`,
    };
  }

  let pacienteId: string | null = solicitacao.paciente_id ?? null;
  let pacienteNome = String(solicitacao.paciente_nome ?? 'Paciente');
  let valorSessao = 120;
  let tipoAtendimento: 'clinica' | 'domiciliar' = 'clinica';
  let pacienteCriado = false;

  if (pacienteId) {
    const { data: paciente } = await supabase
      .from('pacientes')
      .select('id, nome_completo, valor_sessao, tipo_atendimento')
      .eq('id', pacienteId)
      .maybeSingle();
    if (paciente) {
      pacienteNome = paciente.nome_completo;
      valorSessao = Number(paciente.valor_sessao ?? 120);
      tipoAtendimento =
        paciente.tipo_atendimento === 'domiciliar' ? 'domiciliar' : 'clinica';
    }
  } else {
    const nomeAlvo = normalizarNomeComparacao(pacienteNome);
    const { data: pacientes } = await supabase
      .from('pacientes')
      .select('id, nome_completo, valor_sessao, tipo_atendimento');
    const encontrados = (pacientes ?? []).filter(
      (paciente: Record<string, any>) =>
        normalizarNomeComparacao(String(paciente.nome_completo ?? '')) ===
        nomeAlvo,
    );

    if (encontrados.length === 1) {
      pacienteId = encontrados[0].id;
      pacienteNome = encontrados[0].nome_completo;
      valorSessao = Number(encontrados[0].valor_sessao ?? 120);
      tipoAtendimento =
        encontrados[0].tipo_atendimento === 'domiciliar'
          ? 'domiciliar'
          : 'clinica';
    } else {
      const { data: novoPaciente, error: erroPaciente } = await supabase
        .from('pacientes')
        .insert({
          nome_completo: pacienteNome.trim(),
          telefone: solicitacao.paciente_telefone ?? null,
          tipo_atendimento: tipoAtendimento,
          endereco: null,
          valor_sessao: valorSessao,
          ativo: true,
          observacoes:
            'Cadastrado automaticamente ao aprovar solicitação de horário',
        })
        .select('id, nome_completo')
        .single();
      if (erroPaciente || !novoPaciente) {
        return {
          ok: false,
          mensagem: `Não consegui cadastrar o paciente: ${erroPaciente?.message ?? 'erro desconhecido'}`,
        };
      }
      pacienteId = novoPaciente.id;
      pacienteNome = novoPaciente.nome_completo;
      pacienteCriado = true;
    }
  }

  const { error: erroAtendimento } = await supabase
    .from('atendimentos')
    .insert({
      paciente_id: pacienteId,
      data_hora: inicioBloco.toISOString(),
      duracao_minutos: 50,
      tipo_atendimento: tipoAtendimento,
      status: 'realizado',
      valor: valorSessao,
      pago: false,
      data_pagamento: null,
      observacoes: 'Agendado via solicitação aprovada no Telegram',
    });

  if (erroAtendimento) {
    return {
      ok: false,
      mensagem: `Não consegui criar o atendimento: ${erroAtendimento.message}`,
    };
  }

  await supabase
    .from('solicitacoes_agendamento')
    .update({ status: 'aprovado' })
    .eq('id', solicitacao.id);

  await supabase
    .from('solicitacoes_agendamento')
    .update({ status: 'recusado' })
    .eq('status', 'pendente')
    .neq('id', solicitacao.id)
    .gte('data_hora', inicioBloco.toISOString())
    .lt('data_hora', fimBloco.toISOString());

  const quando = inicioBloco.toLocaleString('pt-BR');
  return {
    ok: true,
    pacienteCriado,
    mensagem:
      `Solicitação aprovada e atendimento criado na agenda.\n${pacienteNome} — ${quando}` +
      (pacienteCriado
        ? '\nPaciente cadastrado automaticamente: confira valor da sessão e telefone no sistema.'
        : ''),
  };
}

export async function handleTelegramUpdate(update: Record<string, any>) {
  const updateId = Number(update?.update_id);
  if (Number.isFinite(updateId)) {
    if (await jaProcessouUpdate(updateId)) {
      return;
    }
  }

  const msg = update?.message;
  const cb = update?.callback_query;
  const actorId = Number(msg?.from?.id ?? cb?.from?.id ?? 0);

  if (!actorId || !ALLOWED_IDS.has(actorId)) {
    if (msg?.chat?.id) {
      await tg('sendMessage', {
        chat_id: msg.chat.id,
        text: 'Acesso restrito.',
      });
    }
    return;
  }

  if (Number.isFinite(updateId)) {
    await registrarLog(actorId, 'update_processado', String(updateId), {
      tipo: cb ? 'callback_query' : 'message',
    });
  }

  if (msg?.text) {
    const chatId = msg.chat.id;
    const text = String(msg.text).trim();

    if (text === '/resumo') {
      await tg('sendMessage', {
        chat_id: chatId,
        text: await montarResumoHojeTexto(),
      });
      return;
    }

    if (text === '/pendentes') {
      const { data } = await supabase
        .from('solicitacoes_agendamento')
        .select('id, paciente_nome, data_hora, status')
        .eq('status', 'pendente')
        .order('data_hora', { ascending: true })
        .limit(10);

      if (!data?.length) {
        await tg('sendMessage', {
          chat_id: chatId,
          text: 'Nenhuma solicitação pendente.',
        });
        return;
      }

      for (const s of data) {
        const dt = new Date(s.data_hora).toLocaleString('pt-BR');
        await tg('sendMessage', {
          chat_id: chatId,
          text: `${s.paciente_nome}\nHorário: ${dt}`,
          reply_markup: {
            inline_keyboard: [
              [
                { text: 'Aprovar', callback_data: `ap:${s.id}` },
                { text: 'Recusar', callback_data: `rec:${s.id}` },
              ],
            ],
          },
        });
      }
      return;
    }

    if (text.startsWith('/concluir ')) {
      const id = text.replace('/concluir ', '').trim();
      const { data: att } = await supabase
        .from('atendimentos')
        .update({ status: 'realizado' })
        .eq('id', id)
        .select('id, valor, pacientes(nome_completo, cpf_cnpj)')
        .single();

      await registrarLog(actorId, 'concluir_sessao', id, { ok: Boolean(att) });
      const paciente = Array.isArray(att?.pacientes)
        ? att?.pacientes[0]
        : att?.pacientes;

      await tg('sendMessage', {
        chat_id: chatId,
        text: att
          ? `Sessão concluída.\nPrévia NFS-e: ${paciente?.nome_completo ?? 'Paciente'} — R$ ${Number(att.valor ?? 0).toFixed(2)}`
          : 'Atendimento não encontrado.',
      });
      return;
    }

    if (text.startsWith('/evolucao ')) {
      const raw = text.replace('/evolucao ', '');
      const [id, obs, eva] = raw.split('|').map((v) => v?.trim() ?? '');
      const textoFinal = eva ? `${obs} [EVA: ${eva}/10]`.trim() : obs;
      await supabase
        .from('atendimentos')
        .update({ observacoes: textoFinal })
        .eq('id', id);
      await registrarLog(actorId, 'salvar_evolucao', id, { eva: eva || null });
      await tg('sendMessage', { chat_id: chatId, text: 'Evolução salva.' });
      return;
    }

    if (text === '/cobrancas') {
      const seteDiasAtras = new Date(Date.now() - 7 * 86400000).toISOString();
      const { data } = await supabase
        .from('atendimentos')
        .select('id, valor, data_hora, pacientes(nome_completo)')
        .eq('pago', false)
        .neq('status', 'cancelado')
        .lt('data_hora', seteDiasAtras)
        .limit(15);

      const linhas = (data ?? []).map((d: Record<string, any>) => {
        const paciente = Array.isArray(d.pacientes)
          ? d.pacientes[0]
          : d.pacientes;
        return `- ${paciente?.nome_completo ?? 'Paciente'} — R$ ${Number(d.valor ?? 0).toFixed(2)}`;
      });

      await tg('sendMessage', {
        chat_id: chatId,
        text: linhas.length
          ? `Pendentes há 7+ dias:\n${linhas.join('\n')}`
          : 'Sem cobranças atrasadas há 7+ dias.',
      });
    }
  }

  if (cb?.data) {
    const [acao, id] = String(cb.data).split(':');
    const chatIdCb = cb.message?.chat?.id;

    const { data: solicitacao } = await supabase
      .from('solicitacoes_agendamento')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!solicitacao) {
      await tg('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Solicitação não encontrada.',
      });
      return;
    }

    if (solicitacao.status !== 'pendente') {
      await registrarLog(actorId, 'solicitacao_ja_tratada', id, {
        status: solicitacao.status,
      });
      await tg('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Essa solicitação já foi tratada.',
      });
      await tg('editMessageReplyMarkup', {
        chat_id: chatIdCb,
        message_id: cb.message.message_id,
        reply_markup: { inline_keyboard: [] },
      });
      return;
    }

    if (acao === 'rec') {
      await supabase
        .from('solicitacoes_agendamento')
        .update({ status: 'recusado' })
        .eq('id', id)
        .eq('status', 'pendente');
      await registrarLog(actorId, 'solicitacao_recusado', id, {});
      await tg('answerCallbackQuery', {
        callback_query_id: cb.id,
        text: 'Solicitação recusada',
      });
      await tg('editMessageReplyMarkup', {
        chat_id: chatIdCb,
        message_id: cb.message.message_id,
        reply_markup: { inline_keyboard: [] },
      });
      return;
    }

    const resultado = await aprovarSolicitacaoBot(solicitacao);
    await registrarLog(
      actorId,
      resultado.ok ? 'solicitacao_aprovado' : 'solicitacao_aprovacao_falhou',
      id,
      { pacienteCriado: Boolean(resultado.pacienteCriado) },
    );

    if (chatIdCb) {
      await tg('sendMessage', { chat_id: chatIdCb, text: resultado.mensagem });
    }
    await tg('answerCallbackQuery', {
      callback_query_id: cb.id,
      text: resultado.ok ? 'Solicitação aprovada' : 'Não foi possível aprovar',
    });

    // Só remove os botões quando aprovou; em conflito/erro a solicitação
    // segue pendente e pode ser recusada ou aprovada depois.
    if (resultado.ok) {
      await tg('editMessageReplyMarkup', {
        chat_id: chatIdCb,
        message_id: cb.message.message_id,
        reply_markup: { inline_keyboard: [] },
      });
    }
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  if (!BOT_TOKEN || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    return new Response('Missing required environment variables', {
      status: 500,
    });
  }

  try {
    const update = await req.json();
    await handleTelegramUpdate(update);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('Erro ao processar update do Telegram:', err);
    return new Response(JSON.stringify({ ok: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
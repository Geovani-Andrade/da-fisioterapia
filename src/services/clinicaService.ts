import { supabase } from './supabase';
import type {
  Atendimento,
  NewsletterInscrito,
  NotaFiscal,
  NovoAtendimento,
  NovoPaciente,
  Paciente,
  PerfilNewsletter,
  ResumoFinanceiroPaciente,
  StatusAtendimento,
} from '../types/clinica';

export interface AtendimentoAgenda extends Atendimento {
  paciente_nome: string;
}

export interface NovaNotaFiscalInput {
  paciente_id: string | null;
  paciente_nome: string;
  cpf_cnpj_tomador?: string;
  descricao_servico: string;
  valor: number;
  status?: string;
}

async function verificarConflitoHorario(
  dataHoraIso: string,
  ignorarAtendimentoId?: string,
): Promise<void> {
  const inicioBloco = new Date(dataHoraIso);
  inicioBloco.setMinutes(0, 0, 0);
  const fimBloco = new Date(inicioBloco.getTime() + 60 * 60 * 1000);

  let consulta = supabase
    .from('atendimentos')
    .select('id, pacientes(nome_completo)')
    .gte('data_hora', inicioBloco.toISOString())
    .lt('data_hora', fimBloco.toISOString())
    .neq('status', 'cancelado');

  if (ignorarAtendimentoId) {
    consulta = consulta.neq('id', ignorarAtendimentoId);
  }

  const { data: existentes, error: erroConflito } = await consulta.limit(1);

  if (erroConflito) {
    throw new Error(
      `Erro ao verificar disponibilidade de horário: ${erroConflito.message}`,
    );
  }

  if (existentes && existentes.length > 0) {
    const primeiro = existentes[0] as unknown as {
      pacientes?:
        | { nome_completo?: string }
        | Array<{ nome_completo?: string }>
        | null;
    };
    const relacao = primeiro.pacientes;
    const nomeOcupado = Array.isArray(relacao)
      ? relacao[0]?.nome_completo ?? 'outro paciente'
      : relacao?.nome_completo ?? 'outro paciente';

    const horaFormatada = inicioBloco.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    throw new Error(
      `Já existe um atendimento nesse horário (${horaFormatada}) com ${nomeOcupado}.`,
    );
  }
}

export async function listarPacientes(): Promise<Paciente[]> {
  const { data, error } = await supabase
    .from('pacientes')
    .select('*')
    .order('nome_completo', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar pacientes: ${error.message}`);
  }

  return data ?? [];
}

export async function listarResumoFinanceiroPacientes(): Promise<
  ResumoFinanceiroPaciente[]
> {
  const { data, error } = await supabase
    .from('resumo_financeiro_pacientes')
    .select('*')
    .order('nome_completo', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar resumo financeiro: ${error.message}`);
  }

  return data ?? [];
}

export async function cadastrarPaciente(
  novoPaciente: NovoPaciente,
): Promise<Paciente> {
  const { data, error } = await supabase
    .from('pacientes')
    .insert(novoPaciente)
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao cadastrar paciente: ${error.message}`);
  }

  return data;
}

export async function atualizarPaciente(
  pacienteId: string,
  dados: Partial<NovoPaciente>,
): Promise<Paciente> {
  const { data, error } = await supabase
    .from('pacientes')
    .update(dados)
    .eq('id', pacienteId)
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao atualizar paciente: ${error.message}`);
  }

  return data;
}

export async function registrarAtendimento(
  novoAtendimento: NovoAtendimento,
): Promise<Atendimento> {
  if (novoAtendimento.status !== 'cancelado') {
    await verificarConflitoHorario(novoAtendimento.data_hora);
  }

  const { data, error } = await supabase
    .from('atendimentos')
    .insert(novoAtendimento)
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao registrar atendimento: ${error.message}`);
  }

  return data;
}

export async function reagendarAtendimento(
  atendimentoId: string,
  novaDataHoraIso: string,
  observacaoAnterior?: string | null,
): Promise<void> {
  await verificarConflitoHorario(novaDataHoraIso, atendimentoId);

  const novaDataFormatada = new Date(novaDataHoraIso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const registroReagendamento = `Reagendado para ${novaDataFormatada}`;
  const observacoesAtualizadas = observacaoAnterior
    ? `${observacaoAnterior} • ${registroReagendamento}`
    : registroReagendamento;

  const { error } = await supabase
    .from('atendimentos')
    .update({
      data_hora: novaDataHoraIso,
      status: 'realizado',
      observacoes: observacoesAtualizadas,
    })
    .eq('id', atendimentoId);

  if (error) {
    throw new Error(`Erro ao reagendar atendimento: ${error.message}`);
  }
}

export async function quitarProximaSessaoPendente(
  paciente: ResumoFinanceiroPaciente,
): Promise<'quitada' | 'adiantada'> {
  const { data: pendente, error: erroBusca } = await supabase
    .from('atendimentos')
    .select('id')
    .eq('paciente_id', paciente.id)
    .eq('pago', false)
    .neq('status', 'cancelado')
    .order('data_hora', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (erroBusca) {
    throw new Error(`Erro ao buscar sessão pendente: ${erroBusca.message}`);
  }

  const agoraIso = new Date().toISOString();
  const hojeData = agoraIso.split('T')[0];

  if (pendente) {
    const { error: erroUpdate } = await supabase
      .from('atendimentos')
      .update({
        pago: true,
        data_pagamento: hojeData,
      })
      .eq('id', pendente.id);

    if (erroUpdate) {
      throw new Error(`Erro ao quitar sessão: ${erroUpdate.message}`);
    }

    return 'quitada';
  }

  await registrarAtendimento({
    paciente_id: paciente.id,
    data_hora: agoraIso,
    duracao_minutos: 50,
    tipo_atendimento: paciente.tipo_atendimento,
    status: 'realizado',
    valor: paciente.valor_sessao,
    pago: true,
    data_pagamento: hojeData,
    observacoes: 'Pagamento adiantado',
  });

  return 'adiantada';
}

export async function listarAtendimentosMes(
  ano: number,
  mesIndexZero: number,
): Promise<AtendimentoAgenda[]> {
  const inicioMes = new Date(ano, mesIndexZero, 1, 0, 0, 0, 0).toISOString();
  const fimMes = new Date(ano, mesIndexZero + 1, 1, 0, 0, 0, 0).toISOString();

  const { data, error } = await supabase
    .from('atendimentos')
    .select('*, pacientes(nome_completo)')
    .gte('data_hora', inicioMes)
    .lt('data_hora', fimMes)
    .order('data_hora', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar agenda do mês: ${error.message}`);
  }

  return (data ?? []).map((item) => {
    const registro = item as Atendimento & {
      pacientes: { nome_completo: string } | null;
    };

    return {
      ...registro,
      paciente_nome: registro.pacientes?.nome_completo ?? 'Paciente',
    };
  });
}

export async function atualizarStatusAtendimento(
  atendimentoId: string,
  status: StatusAtendimento,
): Promise<void> {
  const { error } = await supabase
    .from('atendimentos')
    .update({ status })
    .eq('id', atendimentoId);

  if (error) {
    throw new Error(`Erro ao atualizar status do atendimento: ${error.message}`);
  }
}

export async function listarInscritosNewsletter(): Promise<NewsletterInscrito[]> {
  const { data, error } = await supabase
    .from('newsletter_inscritos')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Erro ao carregar inscritos da newsletter: ${error.message}`);
  }

  return (data ?? []) as NewsletterInscrito[];
}

export async function inscreverNewsletter(
  nome: string,
  contato: string,
  perfil: PerfilNewsletter,
): Promise<NewsletterInscrito> {
  const nomeLimpo = nome.trim();
  const contatoLimpo = contato.trim();

  const { error } = await supabase.from('newsletter_inscritos').insert({
    nome: nomeLimpo,
    contato: contatoLimpo,
    perfil,
  });

  if (error) {
    throw new Error(`Erro ao salvar inscrição na newsletter: ${error.message}`);
  }

  return {
    id: crypto.randomUUID(),
    nome: nomeLimpo,
    contato: contatoLimpo,
    perfil,
    created_at: new Date().toISOString(),
  };
}

export async function listarNotasFiscais(): Promise<NotaFiscal[]> {
  const { data, error } = await supabase
    .from('notas_fiscais')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Erro ao carregar notas fiscais: ${error.message}`);
  }

  return (data ?? []) as NotaFiscal[];
}

export async function criarRascunhoNotaFiscal(
  input: NovaNotaFiscalInput,
): Promise<NotaFiscal> {
  const { data, error } = await supabase
    .from('notas_fiscais')
    .insert({
      paciente_id: input.paciente_id,
      paciente_nome: input.paciente_nome.trim(),
      cpf_cnpj_tomador:
        (input.cpf_cnpj_tomador ?? 'Não informado').trim() || 'Não informado',
      descricao_servico: input.descricao_servico.trim(),
      valor: input.valor,
      status: input.status ?? 'Rascunho pronto para API NFS-e',
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao salvar rascunho de nota fiscal: ${error.message}`);
  }

  return data as NotaFiscal;
}
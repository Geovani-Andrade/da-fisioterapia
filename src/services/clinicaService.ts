import { supabase } from './supabase';
import type {
  Atendimento,
  NovoAtendimento,
  NovoPaciente,
  Paciente,
  ResumoFinanceiroPaciente,
  StatusAtendimento,
} from '../types/clinica';

export interface AtendimentoAgenda extends Atendimento {
  paciente_nome: string;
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

export async function registrarAtendimento(
  novoAtendimento: NovoAtendimento,
): Promise<Atendimento> {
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
    status: 'agendado',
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
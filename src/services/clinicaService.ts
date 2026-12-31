import { supabase } from './supabase';
import { traduzirErro } from '../utils/erros';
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
  /** Endereço do paciente, para a sessão em domicílio. */
  paciente_endereco?: string | null;
  paciente_ponto_referencia?: string | null;
}

export interface NovaNotaFiscalInput {
  paciente_id: string | null;
  paciente_nome: string;
  cpf_cnpj_tomador?: string;
  descricao_servico: string;
  valor: number;
  status?: string;
}

export type CategoriaMural =
  | 'Aviso'
  | 'Equipamento'
  | 'Comemoração'
  | 'Dia a dia';

export type PublicoAlvoMural = 'geral' | 'meus_pacientes';
export type StatusMuralPost = 'pendente' | 'aprovado' | 'rejeitado';

export interface MuralPost {
  id: string;
  titulo: string | null;
  categoria: CategoriaMural;
  mensagem: string;
  imagem_url: string | null;
  destaque_importante: boolean;
  publico_alvo: PublicoAlvoMural;
  autor_id: string | null;
  autor_nome: string;
  status: StatusMuralPost;
  criado_em: string;
  aprovado_em: string | null;
}

export interface NovoMuralPostInput {
  titulo?: string;
  categoria: CategoriaMural;
  mensagem: string;
  imagem_url?: string | null;
  destaque_importante: boolean;
  publico_alvo: PublicoAlvoMural;
  autor_id: string;
  autor_nome: string;
  status: StatusMuralPost;
}

export interface HorarioBloqueado {
  id: string;
  data_hora: string;
  criado_em: string;
}

export type StatusSolicitacao = 'pendente' | 'aprovado' | 'recusado';

export interface SolicitacaoAgendamento {
  id: string;
  paciente_id: string | null;
  paciente_nome: string;
  paciente_telefone: string | null;
  data_hora: string;
  /** Local escolhido pelo paciente ao solicitar (clínica ou domicílio). */
  tipo_atendimento?: 'clinica' | 'domiciliar' | null;
  status: StatusSolicitacao;
  criado_em: string;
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
      `Erro ao verificar disponibilidade de horário: ${traduzirErro(erroConflito)}`,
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
    throw new Error(`Erro ao carregar pacientes: ${traduzirErro(error)}`);
  }

  return data ?? [];
}

export interface FisioterapeutaOpcao {
  id: string;
  nome: string;
  telefone: string | null;
  crefito?: string | null;
}

// Lista as fisioterapeutas da plataforma para vincular ao paciente (equipe e
// cadastro do próprio paciente). A tabela perfis não é legível por inteiro
// para authenticated/anon, então o caminho principal é a função estreita
// listar_fisioterapeutas() no banco (security definer, só id/nome/telefone).
// Se a função ainda não existir no Supabase (erro), cai para a consulta
// direta em perfis filtrando só aprovadas. Lista vazia da função é resposta
// válida (nenhuma fisio aprovada) e não cai para a reserva. Se tudo
// falhar, retorna lista vazia sem
// derrubar a tela — o campo fica só com "Sem fisio".
export async function listarFisioterapeutas(): Promise<FisioterapeutaOpcao[]> {
  const { data: viaRpc, error: erroRpc } = await supabase.rpc(
    'listar_fisioterapeutas',
  );

  if (!erroRpc && viaRpc) {
    return viaRpc.map(
      (fisio: {
        id: string;
        nome_completo: string;
        telefone: string | null;
      }) => ({
        id: fisio.id,
        nome: fisio.nome_completo,
        telefone: fisio.telefone ?? null,
        crefito: null,
      }),
    );
  }

  const { data, error } = await supabase
    .from('perfis')
    .select('id, nome_completo, telefone, crefito')
    .eq('tipo_perfil', 'fisioterapeuta')
    .eq('status_aprovacao', 'aprovado')
    .order('nome_completo', { ascending: true });

  if (error) {
    console.error('Erro ao listar fisioterapeutas:', error.message);
    return [];
  }

  return (data ?? []).map((fisio) => ({
    id: fisio.id,
    nome: fisio.nome_completo,
    telefone: fisio.telefone ?? null,
    crefito: fisio.crefito ?? null,
  }));
}

export interface FisioPendente {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  crefito: string | null;
}

// Fila de aprovação: só o dev (gestor) enxerga, garantido no banco pela
// função listar_fisios_pendentes() (security definer + eh_dev()).
export async function listarFisiosPendentes(): Promise<FisioPendente[]> {
  const { data, error } = await supabase.rpc('listar_fisios_pendentes');
  if (error) {
    throw new Error(`Não foi possível carregar a fila: ${traduzirErro(error)}`);
  }
  return (data ?? []).map(
    (fisio: {
      id: string;
      nome_completo: string;
      email: string | null;
      telefone: string | null;
      crefito: string | null;
    }) => ({
      id: fisio.id,
      nome: fisio.nome_completo,
      email: fisio.email ?? null,
      telefone: fisio.telefone ?? null,
      crefito: fisio.crefito ?? null,
    }),
  );
}

export async function decidirFisio(
  id: string,
  decisao: 'aprovado' | 'recusado',
): Promise<boolean> {
  const { data, error } = await supabase.rpc('decidir_fisio', {
    p_id: id,
    p_decisao: decisao,
  });
  if (error) {
    throw new Error(`Não foi possível registrar a decisão: ${traduzirErro(error)}`);
  }
  return data === true;
}

export async function listarResumoFinanceiroPacientes(): Promise<
  ResumoFinanceiroPaciente[]
> {
  const { data, error } = await supabase
    .from('resumo_financeiro_pacientes')
    .select('*')
    .order('nome_completo', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar resumo financeiro: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao cadastrar paciente: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao atualizar paciente: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao registrar atendimento: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao reagendar atendimento: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao buscar sessão pendente: ${traduzirErro(erroBusca)}`);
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
      throw new Error(`Erro ao quitar sessão: ${traduzirErro(erroUpdate)}`);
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

  // Endereço junto para mostrar na sessão em domicílio. Se o SQL do
  // endereço separado ainda não rodou, cai para a consulta antiga.
  let consulta = await supabase
    .from('atendimentos')
    .select(
      '*, pacientes(nome_completo, endereco, cidade, bairro, rua, numero, ponto_referencia)',
    )
    .gte('data_hora', inicioMes)
    .lt('data_hora', fimMes)
    .order('data_hora', { ascending: true });
  if (consulta.error) {
    consulta = await supabase
      .from('atendimentos')
      .select('*, pacientes(nome_completo, endereco)')
      .gte('data_hora', inicioMes)
      .lt('data_hora', fimMes)
      .order('data_hora', { ascending: true });
  }
  const { data, error } = consulta;

  if (error) {
    throw new Error(`Erro ao carregar agenda do mês: ${traduzirErro(error)}`);
  }

  return (data ?? []).map((item) => {
    const registro = item as Atendimento & {
      pacientes: {
        nome_completo: string;
        endereco?: string | null;
        cidade?: string | null;
        bairro?: string | null;
        rua?: string | null;
        numero?: string | null;
        ponto_referencia?: string | null;
      } | null;
    };

    const pac = registro.pacientes;
    const enderecoMontado =
      pac?.rua && pac?.numero
        ? `${pac.rua}, ${pac.numero}${pac.bairro ? ` - ${pac.bairro}` : ''}${pac.cidade ? ` - ${pac.cidade}` : ''}`
        : (pac?.endereco ?? null);
    return {
      ...registro,
      paciente_nome: pac?.nome_completo ?? 'Paciente',
      paciente_endereco: enderecoMontado,
      paciente_ponto_referencia: pac?.ponto_referencia ?? null,
    };
  });
}

export interface PendenciaFinanceira {
  paciente_id: string;
  data_hora: string;
  valor: number;
}

/**
 * Sessões já ocorridas e ainda não pagas (todas, de qualquer mês),
 * da mais antiga para a mais nova. Usado para mostrar há quantos dias
 * está em aberto a pendência mais antiga de cada paciente.
 */
export async function listarPendenciasFinanceiras(): Promise<
  PendenciaFinanceira[]
> {
  const { data, error } = await supabase
    .from('atendimentos')
    .select('paciente_id, data_hora, valor')
    .eq('pago', false)
    .neq('status', 'cancelado')
    .lte('data_hora', new Date().toISOString())
    .order('data_hora', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar pendências: ${traduzirErro(error)}`);
  }

  return (data ?? []) as PendenciaFinanceira[];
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
    throw new Error(`Erro ao atualizar status do atendimento: ${traduzirErro(error)}`);
  }
}

export async function listarInscritosNewsletter(): Promise<NewsletterInscrito[]> {
  const { data, error } = await supabase
    .from('newsletter_inscritos')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(`Erro ao carregar inscritos da newsletter: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao salvar inscrição na newsletter: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao carregar notas fiscais: ${traduzirErro(error)}`);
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
    throw new Error(`Erro ao salvar rascunho de nota fiscal: ${traduzirErro(error)}`);
  }

  return data as NotaFiscal;
}

export async function uploadFotoMural(
  arquivo: File,
  usuarioId: string,
): Promise<string> {
  const extensaoOriginal = arquivo.name.split('.').pop()?.toLowerCase() || 'jpg';
  const extensaoSegura = extensaoOriginal.replace(/[^a-z0-9]/g, '') || 'jpg';
  const caminho = `${usuarioId}/${Date.now()}-${crypto.randomUUID()}.${extensaoSegura}`;

  const { error: erroUpload } = await supabase.storage
    .from('mural-fotos')
    .upload(caminho, arquivo, {
      cacheControl: '3600',
      upsert: false,
    });

  if (erroUpload) {
    throw new Error(`Erro ao enviar foto: ${traduzirErro(erroUpload)}`);
  }

  const { data } = supabase.storage.from('mural-fotos').getPublicUrl(caminho);
  return data.publicUrl;
}

export async function listarPostsMural(): Promise<MuralPost[]> {
  const { data, error } = await supabase
    .from('mural_posts')
    .select('*')
    .order('destaque_importante', { ascending: false })
    .order('criado_em', { ascending: false });

  if (error) {
    throw new Error(`Erro ao carregar mural: ${traduzirErro(error)}`);
  }

  return (data ?? []) as MuralPost[];
}

export async function criarPostMural(
  input: NovoMuralPostInput,
): Promise<MuralPost> {
  const { data, error } = await supabase
    .from('mural_posts')
    .insert({
      titulo: input.titulo?.trim() || null,
      categoria: input.categoria,
      mensagem: input.mensagem.trim(),
      imagem_url: input.imagem_url || null,
      destaque_importante: input.destaque_importante,
      publico_alvo: input.publico_alvo,
      autor_id: input.autor_id,
      autor_nome: input.autor_nome.trim() || 'Equipe Viver Melhor Fisioterapia',
      status: input.status,
      aprovado_em:
        input.status === 'aprovado' ? new Date().toISOString() : null,
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao publicar no mural: ${traduzirErro(error)}`);
  }

  return data as MuralPost;
}

export async function moderarPostMural(
  postId: string,
  novoStatus: 'aprovado' | 'rejeitado',
): Promise<void> {
  const { error } = await supabase
    .from('mural_posts')
    .update({
      status: novoStatus,
      aprovado_em: novoStatus === 'aprovado' ? new Date().toISOString() : null,
    })
    .eq('id', postId);

  if (error) {
    throw new Error(`Erro ao moderar publicação: ${traduzirErro(error)}`);
  }
}

export async function excluirPostMural(postId: string): Promise<void> {
  const { error } = await supabase
    .from('mural_posts')
    .delete()
    .eq('id', postId);

  if (error) {
    throw new Error(`Erro ao excluir publicação: ${traduzirErro(error)}`);
  }
}

export async function listarHorariosBloqueadosMes(
  ano: number,
  mesIndexZero: number,
): Promise<HorarioBloqueado[]> {
  const inicioMes = new Date(ano, mesIndexZero, 1, 0, 0, 0, 0).toISOString();
  const fimMes = new Date(ano, mesIndexZero + 1, 1, 0, 0, 0, 0).toISOString();

  const { data, error } = await supabase
    .from('horarios_bloqueados')
    .select('*')
    .gte('data_hora', inicioMes)
    .lt('data_hora', fimMes)
    .order('data_hora', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar horários bloqueados: ${traduzirErro(error)}`);
  }

  return (data ?? []) as HorarioBloqueado[];
}

export async function bloquearHorario(
  dataHoraIso: string,
): Promise<HorarioBloqueado> {
  const inicioBloco = new Date(dataHoraIso);
  inicioBloco.setMinutes(0, 0, 0);

  const { data, error } = await supabase
    .from('horarios_bloqueados')
    .insert({ data_hora: inicioBloco.toISOString() })
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao bloquear horário: ${traduzirErro(error)}`);
  }

  return data as HorarioBloqueado;
}

export async function desbloquearHorario(bloqueioId: string): Promise<void> {
  const { error } = await supabase
    .from('horarios_bloqueados')
    .delete()
    .eq('id', bloqueioId);

  if (error) {
    throw new Error(`Erro ao liberar horário: ${traduzirErro(error)}`);
  }
}

export async function listarSolicitacoesPendentes(): Promise<
  SolicitacaoAgendamento[]
> {
  const { data, error } = await supabase
    .from('solicitacoes_agendamento')
    .select('*')
    .eq('status', 'pendente')
    .order('data_hora', { ascending: true })
    .order('criado_em', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar solicitações: ${traduzirErro(error)}`);
  }

  return (data ?? []) as SolicitacaoAgendamento[];
}

export async function criarSolicitacaoAgendamento(input: {
  paciente_id: string | null;
  paciente_nome: string;
  paciente_telefone?: string | null;
  data_hora: string;
  /** Local escolhido pelo paciente: clínica ou domicílio. */
  tipo_atendimento?: 'clinica' | 'domiciliar';
}): Promise<SolicitacaoAgendamento> {
  const inicioBloco = new Date(input.data_hora);
  inicioBloco.setMinutes(0, 0, 0);

  const base = {
    paciente_id: input.paciente_id,
    paciente_nome: input.paciente_nome.trim(),
    paciente_telefone: input.paciente_telefone?.trim() || null,
    data_hora: inicioBloco.toISOString(),
    status: 'pendente',
  };
  let resultado = await supabase
    .from('solicitacoes_agendamento')
    .insert({ ...base, tipo_atendimento: input.tipo_atendimento ?? 'clinica' })
    .select()
    .single();
  if (resultado.error && /tipo_atendimento/.test(resultado.error.message)) {
    // SQL do local ainda não rodou: grava sem a coluna nova.
    resultado = await supabase
      .from('solicitacoes_agendamento')
      .insert(base)
      .select()
      .single();
  }
  const { data, error } = resultado;

  if (error) {
    throw new Error(`Erro ao criar solicitação: ${traduzirErro(error)}`);
  }

  return data as SolicitacaoAgendamento;
}

export interface ResultadoAprovacaoSolicitacao {
  pacienteId: string;
  pacienteNome: string;
  pacienteCriado: boolean;
  /** Valor realmente usado no atendimento (cadastro ou informado). */
  valorSessao: number;
  /** Quantas outras solicitações do mesmo horário foram recusadas. */
  quantidadeRecusadas: number;
}

function normalizarNomeComparacao(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Aprova a solicitação criando o atendimento.
 *
 * Valor da sessão: usa o valor do cadastro quando o paciente já existe.
 * Se o paciente ainda não tem cadastro, `valorSessaoInformado` é obrigatório
 * — nunca cadastramos com valor padrão sem confirmação de quem aprovou.
 * Outras solicitações pendentes do mesmo horário são recusadas; quem chama
 * deve avisar isso antes (a tela WhatsApp mostra quantas são).
 */
export async function aprovarSolicitacaoAgendamento(
  solicitacao: SolicitacaoAgendamento,
  valorSessaoInformado?: number | null,
  tipoAtendimento?: 'clinica' | 'domiciliar',
): Promise<ResultadoAprovacaoSolicitacao> {
  const inicioBloco = new Date(solicitacao.data_hora);
  inicioBloco.setMinutes(0, 0, 0);
  const fimBloco = new Date(inicioBloco.getTime() + 60 * 60 * 1000);

  // Conflito primeiro, para não cadastrar paciente à toa se não der para agendar.
  await verificarConflitoHorario(inicioBloco.toISOString());

  // Resolve o paciente: vinculado, encontrado pelo nome ou recém-cadastrado.
  // Sem isso, aprovar uma solicitação sem paciente_id não agendava nada.
  let pacienteId = solicitacao.paciente_id;
  let pacienteNome = solicitacao.paciente_nome;
  let pacienteCriado = false;
  let valorSessao: number | null = null;
  // Local da sessão: quem aprova escolhe (a tela pré-seleciona pelo
  // local que o paciente pediu). Sem escolha de quem aprova, vale o
  // pedido do paciente; sem pedido gravado, a preferência do cadastro.
  let tipoResolvido: 'clinica' | 'domiciliar' =
    tipoAtendimento ??
    (solicitacao.tipo_atendimento === 'domiciliar' ? 'domiciliar' : 'clinica');
  const localJaEscolhido = Boolean(
    tipoAtendimento || solicitacao.tipo_atendimento,
  );

  if (pacienteId) {
    const { data: paciente, error: erroPaciente } = await supabase
      .from('pacientes')
      .select('id, nome_completo, valor_sessao, tipo_atendimento')
      .eq('id', pacienteId)
      .maybeSingle();

    if (erroPaciente) {
      throw new Error(
        `Erro ao conferir o cadastro do paciente: ${erroPaciente.message}`,
      );
    }

    if (paciente) {
      pacienteNome = paciente.nome_completo;
      valorSessao = Number(paciente.valor_sessao);
      if (!localJaEscolhido) {
        tipoResolvido =
          paciente.tipo_atendimento === 'domiciliar'
            ? 'domiciliar'
            : 'clinica';
      }
    }
  } else {
    const nomeAlvo = normalizarNomeComparacao(solicitacao.paciente_nome);
    const pacientes = await listarPacientes();
    const encontrados = pacientes.filter(
      (paciente) =>
        normalizarNomeComparacao(paciente.nome_completo) === nomeAlvo,
    );

    if (encontrados.length === 1) {
      pacienteId = encontrados[0].id;
      pacienteNome = encontrados[0].nome_completo;
      valorSessao = Number(encontrados[0].valor_sessao);
      if (!localJaEscolhido) {
        tipoResolvido = encontrados[0].tipo_atendimento;
      }
    } else {
      if (
        valorSessaoInformado === null ||
        valorSessaoInformado === undefined ||
        !Number.isFinite(valorSessaoInformado) ||
        valorSessaoInformado <= 0
      ) {
        throw new Error(
          'Informe o valor da sessão para aprovar: este paciente ainda não tem cadastro com valor definido, e não cadastramos com valor padrão.',
        );
      }
      valorSessao = valorSessaoInformado;

      const novoPaciente = await cadastrarPaciente({
        nome_completo: solicitacao.paciente_nome.trim(),
        telefone: solicitacao.paciente_telefone?.trim() || null,
        tipo_atendimento: tipoResolvido,
        endereco: null,
        valor_sessao: valorSessao,
        ativo: true,
        observacoes:
          'Cadastrado automaticamente ao aprovar solicitação de horário',
      });
      pacienteId = novoPaciente.id;
      pacienteNome = novoPaciente.nome_completo;
      pacienteCriado = true;
    }
  }

  if (!pacienteId || valorSessao === null || !Number.isFinite(valorSessao) || valorSessao <= 0) {
    throw new Error(
      'O cadastro deste paciente não tem valor de sessão válido. Confira o valor na tela de Pacientes antes de aprovar.',
    );
  }

  // Atendimento sempre criado (com checagem de conflito) antes de aprovar.
  await registrarAtendimento({
    paciente_id: pacienteId,
    data_hora: inicioBloco.toISOString(),
    duracao_minutos: 50,
    tipo_atendimento: tipoResolvido,
    status: 'realizado',
    valor: valorSessao,
    pago: false,
    data_pagamento: null,
    observacoes: 'Agendado via solicitação de horário aprovada',
  });

  const { error: erroAprovar } = await supabase
    .from('solicitacoes_agendamento')
    .update({ status: 'aprovado' })
    .eq('id', solicitacao.id);

  if (erroAprovar) {
    throw new Error(`Erro ao aprovar solicitação: ${traduzirErro(erroAprovar)}`);
  }

  // Conta as concorrentes antes de recusar, para avisar quantas foram.
  const { data: concorrentes, error: erroConcorrentes } = await supabase
    .from('solicitacoes_agendamento')
    .select('id')
    .eq('status', 'pendente')
    .neq('id', solicitacao.id)
    .gte('data_hora', inicioBloco.toISOString())
    .lt('data_hora', fimBloco.toISOString());

  if (erroConcorrentes) {
    throw new Error(
      `Erro ao conferir solicitações do mesmo horário: ${erroConcorrentes.message}`,
    );
  }

  const { error: erroRecusarOutros } = await supabase
    .from('solicitacoes_agendamento')
    .update({ status: 'recusado' })
    .eq('status', 'pendente')
    .neq('id', solicitacao.id)
    .gte('data_hora', inicioBloco.toISOString())
    .lt('data_hora', fimBloco.toISOString());

  if (erroRecusarOutros) {
    throw new Error(
      `Erro ao recusar solicitações concorrentes: ${traduzirErro(erroRecusarOutros)}`,
    );
  }

  return {
    pacienteId,
    pacienteNome,
    pacienteCriado,
    valorSessao,
    quantidadeRecusadas: concorrentes?.length ?? 0,
  };
}

export async function recusarSolicitacaoAgendamento(
  solicitacaoId: string,
): Promise<void> {
  const { error } = await supabase
    .from('solicitacoes_agendamento')
    .update({ status: 'recusado' })
    .eq('id', solicitacaoId);

  if (error) {
    throw new Error(`Erro ao recusar solicitação: ${traduzirErro(error)}`);
  }
}
// ---------------------------------------------------------------------------
// Pedidos de nota fiscal feitos pelo paciente (Fase A)
// Tabela: public.pedidos_nota_fiscal (ver supabase/sql/pedidos_nota_fiscal.sql)
// ---------------------------------------------------------------------------

export type StatusPedidoNota =
  | 'pendente'
  | 'enviado_contador'
  | 'emitida'
  | 'recusado';

export interface PedidoNotaFiscal {
  id: string;
  solicitante_id: string;
  paciente_id: string | null;
  paciente_nome: string;
  cpf_cnpj: string;
  endereco: string | null;
  /** Primeiro dia do mês de referência, 'YYYY-MM-DD'. */
  mes_referencia: string;
  quantidade_sessoes: number | null;
  valor: number | null;
  status: StatusPedidoNota;
  observacao: string | null;
  criado_em: string;
  atualizado_em: string;
}

export async function criarPedidoNotaFiscal(input: {
  paciente_nome: string;
  /** Vínculo forte conta↔paciente (perfis.paciente_id); nulo só no
   *  cadastro antigo ainda sem vínculo. */
  paciente_id?: string | null;
  cpf_cnpj: string;
  endereco: string;
  /** Primeiro dia do mês de referência, 'YYYY-MM-DD'. */
  mes_referencia: string;
}): Promise<PedidoNotaFiscal> {
  // solicitante_id vem do default auth.uid() da tabela (RLS confere).
  const { data, error } = await supabase
    .from('pedidos_nota_fiscal')
    .insert({
      paciente_id: input.paciente_id ?? null,
      paciente_nome: input.paciente_nome.trim(),
      cpf_cnpj: input.cpf_cnpj.trim(),
      endereco: input.endereco.trim() || null,
      mes_referencia: input.mes_referencia,
      status: 'pendente',
    })
    .select()
    .single();

  if (error) {
    // 23505 = unique_violation: já existe pedido pendente deste mês.
    if (error.code === '23505') {
      throw new Error(
        'Você já tem um pedido de nota pendente para este mês. ' +
          'Aguarde o andamento dele em "Meus pedidos" antes de pedir de novo.',
      );
    }
    throw new Error(`Erro ao enviar pedido de nota fiscal: ${traduzirErro(error)}`);
  }

  return data as PedidoNotaFiscal;
}

/** Pedidos do paciente logado (a RLS limita aos próprios). */
export async function listarMeusPedidosNota(): Promise<PedidoNotaFiscal[]> {
  const { data, error } = await supabase
    .from('pedidos_nota_fiscal')
    .select('*')
    .order('criado_em', { ascending: false });

  if (error) {
    throw new Error(`Erro ao carregar seus pedidos: ${traduzirErro(error)}`);
  }

  return (data ?? []) as PedidoNotaFiscal[];
}

/** Todos os pedidos (equipe), do mais novo para o mais antigo. */
export async function listarPedidosNota(): Promise<PedidoNotaFiscal[]> {
  const { data, error } = await supabase
    .from('pedidos_nota_fiscal')
    .select('*')
    .order('criado_em', { ascending: false });

  if (error) {
    throw new Error(`Erro ao carregar pedidos de nota: ${traduzirErro(error)}`);
  }

  return (data ?? []) as PedidoNotaFiscal[];
}

export async function atualizarPedidoNota(
  pedidoId: string,
  campos: Partial<
    Pick<
      PedidoNotaFiscal,
      | 'paciente_id'
      | 'quantidade_sessoes'
      | 'valor'
      | 'status'
      | 'observacao'
    >
  >,
): Promise<PedidoNotaFiscal> {
  const { data, error } = await supabase
    .from('pedidos_nota_fiscal')
    .update({ ...campos, atualizado_em: new Date().toISOString() })
    .eq('id', pedidoId)
    .select()
    .single();

  if (error) {
    throw new Error(`Erro ao atualizar pedido de nota: ${traduzirErro(error)}`);
  }

  return data as PedidoNotaFiscal;
}

export interface PerfilPublicoFisio {
  fisio_id: string;
  nome: string;
  crefito: string | null;
  telefone: string | null;
  chamada: string | null;
  bio: string | null;
  especialidades: string | null;
  cidade: string | null;
  anos_experiencia: number | null;
  formacao: string | null;
  locais_trabalho: string | null;
  foto_url: string | null;
}

// Perfis publicados das fisios aprovadas (página de entrada).
// Se a função ainda não existir no banco, devolve vazio sem quebrar a tela.
export async function listarPerfisPublicos(): Promise<PerfilPublicoFisio[]> {
  const { data, error } = await supabase.rpc('listar_perfis_publicos');
  if (error) return [];
  return (data ?? []) as PerfilPublicoFisio[];
}

export interface MeuPerfilPublico {
  chamada: string;
  bio: string;
  especialidades: string;
  cidade: string;
  anos_experiencia: string;
  formacao: string;
  locais_trabalho: string;
  foto_url: string;
  exibir_whatsapp: boolean;
  publicado: boolean;
}

export async function carregarMeuPerfilPublico(): Promise<MeuPerfilPublico | null> {
  const { data: sessao } = await supabase.auth.getSession();
  const uid = sessao.session?.user.id;
  if (!uid) return null;
  const { data, error } = await supabase
    .from('perfil_publico_fisio')
    .select('*')
    .eq('fisio_id', uid)
    .maybeSingle();
  if (error) throw new Error(`Não foi possível carregar seu perfil: ${traduzirErro(error)}`);
  if (!data) return null;
  return {
    chamada: data.chamada ?? '',
    bio: data.bio ?? '',
    especialidades: data.especialidades ?? '',
    cidade: data.cidade ?? '',
    anos_experiencia: data.anos_experiencia != null ? String(data.anos_experiencia) : '',
    formacao: data.formacao ?? '',
    locais_trabalho: data.locais_trabalho ?? '',
    foto_url: data.foto_url ?? '',
    exibir_whatsapp: data.exibir_whatsapp === true,
    publicado: data.publicado === true,
  };
}

export async function salvarMeuPerfilPublico(perfil: MeuPerfilPublico): Promise<void> {
  const { data: sessao } = await supabase.auth.getSession();
  const uid = sessao.session?.user.id;
  if (!uid) throw new Error('Sessão expirada. Entre de novo.');
  const anos = parseInt(perfil.anos_experiencia, 10);
  const { error } = await supabase.from('perfil_publico_fisio').upsert({
    fisio_id: uid,
    chamada: perfil.chamada.trim() || null,
    bio: perfil.bio.trim() || null,
    especialidades: perfil.especialidades.trim() || null,
    cidade: perfil.cidade.trim() || null,
    anos_experiencia: Number.isFinite(anos) ? anos : null,
    formacao: perfil.formacao.trim() || null,
    locais_trabalho: perfil.locais_trabalho.trim() || null,
    foto_url: perfil.foto_url.trim() || null,
    exibir_whatsapp: perfil.exibir_whatsapp,
    publicado: perfil.publicado,
    atualizado_em: new Date().toISOString(),
  });
  if (error) throw new Error(`Não foi possível salvar: ${traduzirErro(error)}`);
}

// ---------------------------------------------------------------------------
// Vínculo forte conta↔paciente + área do paciente (Meu cadastro)
// Tabelas/funções: supabase/sql/vinculo_paciente_conta.sql e
// supabase/sql/pedidos_troca_fisioterapeuta.sql
// ---------------------------------------------------------------------------

/**
 * Valida WhatsApp brasileiro de celular: DDD (2 dígitos, sem zero na
 * frente) + 9 + 8 dígitos. Aceita com ou sem o 55 do país e com
 * parênteses/espaços/hífen. Devolve só os 11 dígitos, ou null se inválido.
 */
export function validarWhatsAppBr(entrada: string): string | null {
  let digitos = entrada.replace(/\D/g, '');
  if ((digitos.length === 12 || digitos.length === 13) && digitos.startsWith('55')) {
    digitos = digitos.slice(2);
  }
  if (!/^[1-9][0-9]9[0-9]{8}$/.test(digitos)) return null;
  return digitos;
}

export function formatarWhatsAppBr(digitos: string): string {
  const d = validarWhatsAppBr(digitos);
  if (!d) return digitos;
  return `(${d.slice(0, 2)}) ${d[2]} ${d.slice(3, 7)}-${d.slice(7)}`;
}

export interface PacienteLogado {
  /** id em public.pacientes; null se ainda não há registro vinculado. */
  pacienteId: string | null;
  nome: string;
  telefone: string | null;
  fisioterapeutaId: string | null;
  fisioterapeutaNome: string | null;
  fisioterapeutaWhatsapp: string | null;
  /** Endereço em partes, para o paciente conferir/corrigir em Meu cadastro. */
  endereco: string | null;
  cidade: string | null;
  bairro: string | null;
  rua: string | null;
  numero: string | null;
  pontoReferencia: string | null;
  tipoAtendimento: string | null;
  /** true quando veio da reserva temporária por nome exato único
   *  (conta antiga, perfis.paciente_id ainda nulo). */
  viaNome: boolean;
}

interface LinhaPerfilPaciente {
  nome_completo: string | null;
  telefone: string | null;
  fisioterapeuta_id: string | null;
  paciente_id?: string | null;
}

/**
 * Quem é o paciente logado, pelo vínculo forte (perfis.paciente_id).
 * Reserva temporária e segura: só se paciente_id estiver nulo, procura
 * em pacientes pelo nome EXATO (sem pedaço de nome) e só aceita se
 * houver exatamente um registro com esse nome. Se a coluna paciente_id
 * ainda não existir no banco (SQL não rodado), cai para a leitura antiga
 * sem quebrar a tela.
 */
function camposEnderecoPaciente(paciente: {
  endereco?: string | null;
  cidade?: string | null;
  bairro?: string | null;
  rua?: string | null;
  numero?: string | null;
  ponto_referencia?: string | null;
  tipo_atendimento?: string | null;
}) {
  return {
    endereco: paciente.endereco ?? null,
    cidade: paciente.cidade ?? null,
    bairro: paciente.bairro ?? null,
    rua: paciente.rua ?? null,
    numero: paciente.numero ?? null,
    pontoReferencia: paciente.ponto_referencia ?? null,
    tipoAtendimento: paciente.tipo_atendimento ?? null,
  };
}

export async function resolverPacienteLogado(): Promise<PacienteLogado | null> {
  const { data: sessao } = await supabase.auth.getSession();
  const usuario = sessao.session?.user;
  if (!usuario) return null;

  let perfil: LinhaPerfilPaciente | null;
  const comVinculo = await supabase
    .from('perfis')
    .select('nome_completo, telefone, fisioterapeuta_id, paciente_id')
    .eq('id', usuario.id)
    .maybeSingle();
  if (!comVinculo.error) {
    perfil = comVinculo.data as LinhaPerfilPaciente | null;
  } else {
    const semVinculo = await supabase
      .from('perfis')
      .select('nome_completo, telefone, fisioterapeuta_id')
      .eq('id', usuario.id)
      .maybeSingle();
    perfil = semVinculo.data as LinhaPerfilPaciente | null;
  }

  const nome =
    perfil?.nome_completo ||
    (usuario.user_metadata?.nome_completo as string | undefined) ||
    '';
  const base: PacienteLogado = {
    pacienteId: null,
    nome,
    telefone: perfil?.telefone ?? null,
    fisioterapeutaId:
      perfil?.fisioterapeuta_id ??
      (usuario.user_metadata?.fisioterapeuta_id as string | undefined) ??
      null,
    fisioterapeutaNome:
      (usuario.user_metadata?.fisioterapeuta_nome as string | undefined) ??
      null,
    fisioterapeutaWhatsapp:
      (usuario.user_metadata?.fisioterapeuta_whatsapp as string | undefined) ??
      null,
    endereco: null,
    cidade: null,
    bairro: null,
    rua: null,
    numero: null,
    pontoReferencia: null,
    tipoAtendimento: null,
    viaNome: false,
  };

  const colunasPaciente =
    'id, nome_completo, telefone, fisioterapeuta_id, fisioterapeuta_nome, fisioterapeuta_whatsapp, endereco, cidade, bairro, rua, numero, ponto_referencia, tipo_atendimento';
  // Se o SQL do endereço separado ainda não rodou, as colunas novas não
  // existem e a consulta falha: cai para as colunas antigas sem quebrar.
  const colunasAntigas =
    'id, nome_completo, telefone, fisioterapeuta_id, fisioterapeuta_nome, fisioterapeuta_whatsapp, endereco, tipo_atendimento';

  async function buscarPacientePorId(id: string) {
    const completa = await supabase
      .from('pacientes')
      .select(colunasPaciente)
      .eq('id', id)
      .maybeSingle();
    if (!completa.error) return completa.data;
    const antiga = await supabase
      .from('pacientes')
      .select(colunasAntigas)
      .eq('id', id)
      .maybeSingle();
    return antiga.data;
  }

  async function buscarPacientesPorNome(nomeBusca: string) {
    const completa = await supabase
      .from('pacientes')
      .select(colunasPaciente)
      .ilike('nome_completo', nomeBusca)
      .limit(2);
    if (!completa.error) return completa.data;
    const antiga = await supabase
      .from('pacientes')
      .select(colunasAntigas)
      .ilike('nome_completo', nomeBusca)
      .limit(2);
    return antiga.data;
  }

  if (perfil?.paciente_id) {
    const paciente = await buscarPacientePorId(perfil.paciente_id);
    if (paciente) {
      return {
        pacienteId: paciente.id,
        nome: paciente.nome_completo || nome,
        telefone: paciente.telefone ?? base.telefone,
        fisioterapeutaId: paciente.fisioterapeuta_id ?? base.fisioterapeutaId,
        fisioterapeutaNome:
          paciente.fisioterapeuta_nome ?? base.fisioterapeutaNome,
        fisioterapeutaWhatsapp:
          paciente.fisioterapeuta_whatsapp ?? base.fisioterapeutaWhatsapp,
        ...camposEnderecoPaciente(paciente),
        viaNome: false,
      };
    }
    // Vínculo aponta para registro que não veio (apagado/sem permissão):
    // mantém o id, a equipe confere; não inventa outro pelo nome.
    return { ...base, pacienteId: perfil.paciente_id };
  }

  // Reserva temporária por nome: exato e único, só sem vínculo.
  if (nome.trim()) {
    const candidatos = await buscarPacientesPorNome(nome.trim());
    if (candidatos && candidatos.length === 1) {
      const paciente = candidatos[0];
      return {
        pacienteId: paciente.id,
        nome: paciente.nome_completo || nome,
        telefone: paciente.telefone ?? base.telefone,
        fisioterapeutaId: paciente.fisioterapeuta_id ?? base.fisioterapeutaId,
        fisioterapeutaNome:
          paciente.fisioterapeuta_nome ?? base.fisioterapeutaNome,
        fisioterapeutaWhatsapp:
          paciente.fisioterapeuta_whatsapp ?? base.fisioterapeutaWhatsapp,
        ...camposEnderecoPaciente(paciente),
        viaNome: true,
      };
    }
  }

  return base;
}

/**
 * Paciente corrige o próprio WhatsApp. A gravação passa pela função
 * atualizar_meu_whatsapp() no banco, que só mexe no registro do próprio
 * paciente (vínculo forte; reserva por nome exato único se ainda sem
 * vínculo) e atualiza pacientes.telefone + perfis.telefone juntos.
 */
export async function atualizarMeuWhatsApp(entrada: string): Promise<string> {
  const digitos = validarWhatsAppBr(entrada);
  if (!digitos) {
    throw new Error(
      'Confira o WhatsApp: precisa ter DDD + 9 + 8 números. Exemplo: (35) 9 9999-9999.',
    );
  }
  const { data, error } = await supabase.rpc('atualizar_meu_whatsapp', {
    p_telefone: digitos,
  });
  if (error) {
    throw new Error(
      'Não foi possível salvar agora. Se continuar, fale com a clínica pelo WhatsApp.',
    );
  }
  if (data !== true) {
    throw new Error(
      'Não encontramos seu cadastro de paciente para atualizar. Fale com a clínica pelo WhatsApp.',
    );
  }
  return formatarWhatsAppBr(digitos);
}

/**
 * Paciente corrige o próprio endereço (cidade, bairro, rua, número e
 * ponto de referência). Passa pela função atualizar_meu_endereco() no
 * banco, que só mexe no registro do próprio paciente e mantém o campo
 * antigo `endereco` com o texto montado.
 */
export async function atualizarMeuEndereco(partes: {
  cidade: string;
  bairro: string;
  rua: string;
  numero: string;
  pontoReferencia: string;
}): Promise<void> {
  const { data, error } = await supabase.rpc('atualizar_meu_endereco', {
    p_cidade: partes.cidade.trim(),
    p_bairro: partes.bairro.trim(),
    p_rua: partes.rua.trim(),
    p_numero: partes.numero.trim(),
    p_ponto_referencia: partes.pontoReferencia.trim(),
  });
  if (error) {
    throw new Error(
      'Não foi possível salvar agora. Se continuar, fale com a clínica pelo WhatsApp.',
    );
  }
  if (data !== true) {
    throw new Error(
      'Não encontramos seu cadastro de paciente para atualizar. Fale com a clínica pelo WhatsApp.',
    );
  }
}

/**
 * Paciente grava a própria preferência de local (clínica ou domicílio).
 * É só preferência: cada sessão pode ser em outro local, quem agenda
 * escolhe na hora.
 */
export async function atualizarMinhaPreferenciaLocal(
  tipo: 'clinica' | 'domiciliar',
): Promise<void> {
  const { data, error } = await supabase.rpc(
    'atualizar_minha_preferencia_local',
    { p_tipo_atendimento: tipo },
  );
  if (error) {
    throw new Error(
      'Não foi possível salvar agora. Se continuar, fale com a clínica pelo WhatsApp.',
    );
  }
  if (data !== true) {
    throw new Error(
      'Não encontramos seu cadastro de paciente para atualizar. Fale com a clínica pelo WhatsApp.',
    );
  }
}

// --- Pedido de troca de fisioterapeuta (fila da equipe) --------------------

export type StatusPedidoTroca = 'pendente' | 'aprovado' | 'recusado';

export interface PedidoTrocaFisioterapeuta {
  id: string;
  solicitante_id: string;
  paciente_id: string | null;
  paciente_nome: string;
  paciente_telefone: string | null;
  fisioterapeuta_atual_id: string | null;
  fisioterapeuta_atual_nome: string | null;
  fisioterapeuta_desejada_id: string;
  fisioterapeuta_desejada_nome: string;
  motivo: string | null;
  status: StatusPedidoTroca;
  observacao_equipe: string | null;
  criado_em: string;
  decidido_em: string | null;
}

/**
 * Paciente pede a troca; NÃO troca direto. O pedido entra na fila da
 * equipe (tela WhatsApp) e o histórico (atendimentos, pedidos antigos)
 * fica como está.
 */
export async function criarPedidoTrocaFisioterapeuta(input: {
  paciente: PacienteLogado;
  fisioterapeutaDesejadaId: string;
  fisioterapeutaDesejadaNome: string;
  motivo?: string;
}): Promise<PedidoTrocaFisioterapeuta> {
  const { data, error } = await supabase
    .from('pedidos_troca_fisioterapeuta')
    .insert({
      // Sem vínculo forte ainda, paciente_id vai nulo (a trava do banco
      // não aceita apontar para o registro de outra pessoa); o nome e o
      // telefone identificam o pedido para a equipe.
      paciente_id: input.paciente.viaNome ? null : input.paciente.pacienteId,
      paciente_nome: input.paciente.nome.trim(),
      paciente_telefone: input.paciente.telefone,
      fisioterapeuta_atual_id: input.paciente.fisioterapeutaId,
      fisioterapeuta_atual_nome: input.paciente.fisioterapeutaNome,
      fisioterapeuta_desejada_id: input.fisioterapeutaDesejadaId,
      fisioterapeuta_desejada_nome: input.fisioterapeutaDesejadaNome,
      motivo: input.motivo?.trim() || null,
      status: 'pendente',
    })
    .select()
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error(
        'Você já tem um pedido de troca aguardando a equipe. Aguarde a resposta antes de pedir de novo.',
      );
    }
    throw new Error(`Erro ao enviar pedido de troca: ${error.message}`);
  }
  return data as PedidoTrocaFisioterapeuta;
}

/** Pedidos do paciente logado (a trava do banco limita aos próprios). */
export async function listarMeusPedidosTroca(): Promise<
  PedidoTrocaFisioterapeuta[]
> {
  const { data, error } = await supabase
    .from('pedidos_troca_fisioterapeuta')
    .select('*')
    .order('criado_em', { ascending: false });
  if (error) {
    throw new Error(`Erro ao carregar seus pedidos: ${error.message}`);
  }
  return (data ?? []) as PedidoTrocaFisioterapeuta[];
}

/** Fila da equipe: pedidos pendentes, do mais antigo para o mais novo. */
export async function listarPedidosTrocaPendentes(): Promise<
  PedidoTrocaFisioterapeuta[]
> {
  const { data, error } = await supabase
    .from('pedidos_troca_fisioterapeuta')
    .select('*')
    .eq('status', 'pendente')
    .order('criado_em', { ascending: true });
  if (error) {
    throw new Error(`Erro ao carregar pedidos de troca: ${error.message}`);
  }
  return (data ?? []) as PedidoTrocaFisioterapeuta[];
}

/**
 * Equipe decide o pedido. Aprovar troca a fisioterapeuta responsável no
 * cadastro do paciente e na conta dele, sem apagar histórico; recusar
 * só fecha o pedido. Tudo pela função decidir_troca_fisioterapeuta().
 */
export async function decidirPedidoTroca(
  pedidoId: string,
  decisao: 'aprovado' | 'recusado',
): Promise<void> {
  const { data, error } = await supabase.rpc('decidir_troca_fisioterapeuta', {
    p_id: pedidoId,
    p_decisao: decisao,
  });
  if (error) {
    throw new Error(`Não foi possível registrar a decisão: ${error.message}`);
  }
  if (data !== true) {
    throw new Error(
      'Este pedido já foi decidido ou não foi encontrado. Atualize a tela.',
    );
  }
}

// ---------------------------------------------------------------------------
// Lista de espera sem login (página de entrada pública)
// Tabela: supabase/sql/lista_espera.sql — rodar ANTES do merge.
// Visitante (anon) só insere; equipe lê e muda o status.
// ---------------------------------------------------------------------------

export type StatusListaEspera = 'novo' | 'chamado' | 'agendado' | 'descartado';
export type PreferenciaHorario = 'manha' | 'tarde' | 'noite' | 'qualquer';

export interface ItemListaEspera {
  id: string;
  nome: string;
  whatsapp: string;
  procura: string | null;
  preferencia_horario: PreferenciaHorario;
  cidade_bairro: string | null;
  status: StatusListaEspera;
  criado_em: string;
}

export async function entrarListaEspera(input: {
  nome: string;
  whatsapp: string;
  procura?: string;
  preferenciaHorario: PreferenciaHorario;
  cidadeBairro?: string;
}): Promise<void> {
  const digitos = validarWhatsAppBr(input.whatsapp);
  if (!digitos) {
    throw new Error(
      'Confira o WhatsApp: precisa ser celular com DDD, por exemplo (35) 9 9999-9999.',
    );
  }
  const nome = input.nome.trim();
  if (nome.length < 2) throw new Error('Escreva seu nome.');
  const { error } = await supabase.from('lista_espera').insert({
    nome,
    whatsapp: digitos,
    procura: input.procura?.trim() || null,
    preferencia_horario: input.preferenciaHorario,
    cidade_bairro: input.cidadeBairro?.trim() || null,
  });
  if (error) throw new Error(`Não foi possível enviar: ${traduzirErro(error)}`);
}

export async function listarListaEspera(): Promise<ItemListaEspera[]> {
  const { data, error } = await supabase
    .from('lista_espera')
    .select('id, nome, whatsapp, procura, preferencia_horario, cidade_bairro, status, criado_em')
    .in('status', ['novo', 'chamado'])
    .order('criado_em', { ascending: true });
  if (error) throw new Error(`Erro ao carregar lista de espera: ${traduzirErro(error)}`);
  return (data ?? []) as ItemListaEspera[];
}

export async function atualizarStatusListaEspera(
  id: string,
  status: StatusListaEspera,
): Promise<void> {
  const { error } = await supabase
    .from('lista_espera')
    .update({ status, atualizado_em: new Date().toISOString() })
    .eq('id', id);
  if (error) throw new Error(`Não foi possível atualizar: ${traduzirErro(error)}`);
}

// ---------------------------------------------------------------------------
// Fila do lembrete de WhatsApp: pedidos de remarcar/cancelar (Fase 1)
// O paciente toca no botão do lembrete; NADA é cancelado sozinho.
// O pedido fica aqui até a equipe resolver e marcar como resolvido.
// SQL: supabase/sql/whatsapp_fase1.sql (e whatsapp_lembretes.sql).
// ---------------------------------------------------------------------------

export interface PedidoRemarcarCancelar {
  id: string;
  paciente_id: string;
  paciente_nome: string;
  paciente_telefone: string | null;
  data_hora: string;
  confirmacao_status: 'remarcar_solicitado' | 'cancelar_solicitado';
  confirmacao_em: string | null;
}

export async function listarPedidosRemarcarCancelar(): Promise<
  PedidoRemarcarCancelar[]
> {
  const { data, error } = await supabase
    .from('atendimentos')
    .select(
      'id, paciente_id, paciente_telefone, data_hora, confirmacao_status, confirmacao_em, pacientes(nome_completo, telefone)',
    )
    .in('confirmacao_status', ['remarcar_solicitado', 'cancelar_solicitado'])
    .is('confirmacao_resolvido_em', null)
    .neq('status', 'cancelado')
    .order('confirmacao_em', { ascending: true });

  if (error) {
    throw new Error(`Erro ao carregar pedidos do lembrete: ${traduzirErro(error)}`);
  }

  return (data ?? []).map((item) => {
    const registro = item as unknown as {
      id: string;
      paciente_id: string;
      paciente_telefone: string | null;
      data_hora: string;
      confirmacao_status: 'remarcar_solicitado' | 'cancelar_solicitado';
      confirmacao_em: string | null;
      pacientes: { nome_completo: string; telefone: string | null } | null;
    };
    return {
      id: registro.id,
      paciente_id: registro.paciente_id,
      paciente_nome: registro.pacientes?.nome_completo ?? 'Paciente',
      paciente_telefone:
        registro.paciente_telefone ?? registro.pacientes?.telefone ?? null,
      data_hora: registro.data_hora,
      confirmacao_status: registro.confirmacao_status,
      confirmacao_em: registro.confirmacao_em,
    };
  });
}

export async function resolverPedidoRemarcarCancelar(
  atendimentoId: string,
): Promise<void> {
  const { error } = await supabase
    .from('atendimentos')
    .update({ confirmacao_resolvido_em: new Date().toISOString() })
    .eq('id', atendimentoId);

  if (error) {
    throw new Error(`Não foi possível marcar como resolvido: ${traduzirErro(error)}`);
  }
}

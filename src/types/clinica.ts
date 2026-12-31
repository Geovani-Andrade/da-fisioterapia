export type TipoAtendimento = 'clinica' | 'domiciliar';

export type StatusAtendimento = 'agendado' | 'realizado' | 'cancelado' | 'faltou';

/** Resposta do paciente ao lembrete de WhatsApp (Fase 1). */
export type ConfirmacaoStatus =
  | 'pendente'
  | 'confirmado'
  | 'remarcar_solicitado'
  | 'cancelar_solicitado';

export interface Paciente {
  id: string;
  nome_completo: string;
  telefone: string | null;
  tipo_atendimento: TipoAtendimento;
  endereco: string | null;
  // Endereço em partes (consulta domiciliar). O campo `endereco` acima
  // guarda o texto montado, para compatibilidade com cadastros antigos.
  cidade?: string | null;
  bairro?: string | null;
  rua?: string | null;
  numero?: string | null;
  ponto_referencia?: string | null;
  valor_sessao: number;
  ativo: boolean;
  observacoes: string | null;
  cpf_cnpj?: string | null;
  // Fisioterapeuta responsável (opcional: cadastro automático ao aprovar
  // solicitação não informa fisio).
  fisioterapeuta_id?: string | null;
  fisioterapeuta_nome?: string | null;
  fisioterapeuta_whatsapp?: string | null;
  criado_em: string;
}

export type NovoPaciente = Omit<Paciente, 'id' | 'criado_em'>;

export interface Atendimento {
  id: string;
  paciente_id: string;
  paciente_telefone?: string | null;
  data_hora: string;
  duracao_minutos?: number;
  tipo_atendimento: TipoAtendimento;
  status: StatusAtendimento;
  valor: number;
  pago: boolean;
  data_pagamento: string | null;
  observacoes: string | null;
  confirmacao_status?: ConfirmacaoStatus | null;
  confirmacao_em?: string | null;
  confirmacao_resolvido_em?: string | null;
  criado_em: string;
}

export type NovoAtendimento = Omit<Atendimento, 'id' | 'criado_em'>;

export interface ResumoFinanceiroPaciente {
  id: string;
  nome_completo: string;
  telefone: string | null;
  tipo_atendimento: TipoAtendimento;
  valor_sessao: number;
  ativo: boolean;
  total_sessoes_realizadas: number;
  sessoes_pagas: number;
  sessoes_a_receber: number;
  valor_a_receber: number;
  valor_recebido: number;
}

export type PerfilNewsletter = 'Paciente' | 'Fisioterapeuta' | 'Empresa';

export interface NewsletterInscrito {
  id: string;
  nome: string;
  contato: string;
  perfil: PerfilNewsletter;
  created_at: string;
}

export interface NotaFiscal {
  id: string;
  paciente_id: string | null;
  paciente_nome: string;
  cpf_cnpj_tomador: string;
  descricao_servico: string;
  valor: number;
  status: string;
  created_at: string;
}
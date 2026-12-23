import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  atualizarPaciente,
  cadastrarPaciente,
  listarPacientes,
  listarResumoFinanceiroPacientes,
  quitarProximaSessaoPendente,
  registrarAtendimento,
} from '../services/clinicaService';
import type {
  Paciente,
  ResumoFinanceiroPaciente,
  TipoAtendimento,
} from '../types/clinica';

type ModoPacientesView = 'cadastro' | 'financeiro' | 'todos';
type TipoLancamentoSessao = 'a_receber' | 'paga';
type FiltroStatusPaciente = 'todos' | 'ativos' | 'inativos';
type FiltroTipoPaciente = 'todos' | TipoAtendimento;

interface PacientesViewProps {
  modo?: ModoPacientesView;
}

const BREAKPOINT_MOBILE = 820;
const PHI = 1.618;

function verificarTelaMobile(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= BREAKPOINT_MOBILE;
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatarTipoAtendimento(tipo: TipoAtendimento): string {
  return tipo === 'domiciliar' ? 'Domiciliar' : 'Clínica';
}

function formatarNomeExibicao(nome: string): string {
  const minusculas = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return nome
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((palavra, indice) => {
      if (!palavra) return '';
      if (indice > 0 && minusculas.has(palavra)) {
        return palavra;
      }
      return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    })
    .join(' ');
}

function montarLinkWhatsApp(
  telefone: string | null | undefined,
  nome: string,
): string | null {
  if (!telefone) return null;
  let digitos = telefone.replace(/\D/g, '');
  if (digitos.length < 10) return null;
  if (!digitos.startsWith('55')) digitos = `55${digitos}`;
  const msg = `Olá, ${formatarNomeExibicao(nome)}! Tudo bem? Aqui é da DA Fisioterapia.`;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(msg)}`;
}

function descreverSessoesPaciente(p: ResumoFinanceiroPaciente): string {
  const realizadas = Number(p.total_sessoes_realizadas ?? 0);
  const pagas = Number(p.sessoes_pagas ?? 0);
  const aReceber = Number(p.sessoes_a_receber ?? 0);
  return `${realizadas} realizada(s) • ${pagas} paga(s) • ${aReceber} a receber`;
}

export function PacientesView({ modo = 'todos' }: PacientesViewProps) {
  const [isMobile, setIsMobile] = useState<boolean>(() => verificarTelaMobile());
  const [pacientesResumo, setPacientesResumo] = useState<
    ResumoFinanceiroPaciente[]
  >([]);
  const [pacientesCadastro, setPacientesCadastro] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);

  const [buscaPaciente, setBuscaPaciente] = useState('');
  const [filtroStatus, setFiltroStatus] =
    useState<FiltroStatusPaciente>('todos');
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipoPaciente>('todos');

  const [buscaFinanceiro, setBuscaFinanceiro] = useState('');
  const [acaoFinanceiraId, setAcaoFinanceiraId] = useState<string | null>(null);

  // Lançamento rápido em lote/formulário
  const [pacienteLancamentoId, setPacienteLancamentoId] = useState('');
  const [tipoLancamento, setTipoLancamento] =
    useState<TipoLancamentoSessao>('a_receber');
  const [quantidadeLancamentoTexto, setQuantidadeLancamentoTexto] =
    useState('1');
  const [salvandoLancamento, setSalvandoLancamento] = useState(false);

  // Formulário de novo paciente
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [telefone, setTelefone] = useState('');
  const [tipoAtendimento, setTipoAtendimento] =
    useState<TipoAtendimento>('clinica');
  const [endereco, setEndereco] = useState('');
  const [valorSessao, setValorSessao] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);

  // Edição de paciente existente
  const [pacienteEditandoId, setPacienteEditandoId] = useState<string | null>(
    null,
  );
  const [editNome, setEditNome] = useState('');
  const [editTelefone, setEditTelefone] = useState('');
  const [editTipo, setEditTipo] = useState<TipoAtendimento>('clinica');
  const [editEndereco, setEditEndereco] = useState('');
  const [editValorSessao, setEditValorSessao] = useState('');
  const [editObservacoes, setEditObservacoes] = useState('');
  const [editAtivo, setEditAtivo] = useState(true);
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);

  useEffect(() => {
    function handleResize() {
      setIsMobile(verificarTelaMobile());
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  async function carregarDados() {
    try {
      setCarregando(true);
      setErro(null);
      const [listaResumo, listaCompleta] = await Promise.all([
        listarResumoFinanceiroPacientes(),
        listarPacientes(),
      ]);
      setPacientesResumo(listaResumo);
      setPacientesCadastro(listaCompleta);
      if (listaResumo.length > 0) {
        setPacienteLancamentoId((atual) =>
          atual && listaResumo.some((item) => item.id === atual)
            ? atual
            : listaResumo[0].id,
        );
      }
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao carregar pacientes.',
      );
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarDados();
  }, []);

  const pacientesFiltrados = useMemo(() => {
    const termo = buscaPaciente.trim().toLowerCase();

    return pacientesCadastro.filter((p) => {
      if (filtroStatus === 'ativos' && !p.ativo) return false;
      if (filtroStatus === 'inativos' && p.ativo) return false;
      if (filtroTipo !== 'todos' && p.tipo_atendimento !== filtroTipo) {
        return false;
      }

      if (!termo) return true;
      const nome = p.nome_completo.toLowerCase();
      const tel = (p.telefone ?? '').toLowerCase();
      const tipo = formatarTipoAtendimento(p.tipo_atendimento).toLowerCase();
      return (
        nome.includes(termo) || tel.includes(termo) || tipo.includes(termo)
      );
    });
  }, [pacientesCadastro, buscaPaciente, filtroStatus, filtroTipo]);

  const resumoFiltrados = useMemo(() => {
    const termo = buscaFinanceiro.trim().toLowerCase();
    if (!termo) return pacientesResumo;

    return pacientesResumo.filter((p) => {
      const nome = p.nome_completo.toLowerCase();
      const tipo = formatarTipoAtendimento(p.tipo_atendimento).toLowerCase();
      return nome.includes(termo) || tipo.includes(termo);
    });
  }, [pacientesResumo, buscaFinanceiro]);

  const resumoCadastro = useMemo(() => {
    const total = pacientesCadastro.length;
    const ativos = pacientesCadastro.filter((p) => p.ativo).length;
    const domiciliares = pacientesCadastro.filter(
      (p) => p.tipo_atendimento === 'domiciliar',
    ).length;
    return { total, ativos, domiciliares };
  }, [pacientesCadastro]);

  const totaisGerais = useMemo(() => {
    return pacientesResumo.reduce(
      (acc, p) => {
        acc.realizadas += Number(p.total_sessoes_realizadas ?? 0);
        acc.pagas += Number(p.sessoes_pagas ?? 0);
        acc.aReceberQtd += Number(p.sessoes_a_receber ?? 0);
        acc.valorAReceber += Number(p.valor_a_receber ?? 0);
        acc.valorRecebido += Number(p.valor_recebido ?? 0);
        return acc;
      },
      {
        realizadas: 0,
        pagas: 0,
        aReceberQtd: 0,
        valorAReceber: 0,
        valorRecebido: 0,
      },
    );
  }, [pacientesResumo]);

  const pacienteSelecionadoLancamento = useMemo(() => {
    return (
      pacientesResumo.find((item) => item.id === pacienteLancamentoId) ?? null
    );
  }, [pacientesResumo, pacienteLancamentoId]);

  const quantidadeLancamento = useMemo(() => {
    const parsed = Math.floor(Number(quantidadeLancamentoTexto) || 0);
    return Math.max(1, Math.min(50, parsed));
  }, [quantidadeLancamentoTexto]);

  function iniciarEdicao(paciente: Paciente) {
    setPacienteEditandoId(paciente.id);
    setEditNome(paciente.nome_completo);
    setEditTelefone(paciente.telefone ?? '');
    setEditTipo(paciente.tipo_atendimento);
    setEditEndereco(paciente.endereco ?? '');
    setEditValorSessao(String(paciente.valor_sessao));
    setEditObservacoes(paciente.observacoes ?? '');
    setEditAtivo(paciente.ativo);
    setErro(null);
    setMensagemSucesso(null);
  }

  function cancelarEdicao() {
    setPacienteEditandoId(null);
    setErro(null);
  }

  async function handleSalvarEdicao(e: FormEvent) {
    e.preventDefault();
    if (!pacienteEditandoId) return;

    const valorNumerico = Number(editValorSessao.replace(',', '.'));
    if (
      !editNome.trim() ||
      Number.isNaN(valorNumerico) ||
      valorNumerico < 0
    ) {
      setErro('Informe o nome completo e um valor de sessão válido.');
      return;
    }

    try {
      setSalvandoEdicao(true);
      setErro(null);
      setMensagemSucesso(null);

      await atualizarPaciente(pacienteEditandoId, {
        nome_completo: editNome.trim(),
        telefone: editTelefone.trim() || null,
        tipo_atendimento: editTipo,
        endereco: editTipo === 'domiciliar' ? editEndereco.trim() || null : null,
        valor_sessao: valorNumerico,
        ativo: editAtivo,
        observacoes: editObservacoes.trim() || null,
      });

      setPacienteEditandoId(null);
      setMensagemSucesso('Dados e observações do paciente atualizados.');
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao atualizar paciente.',
      );
    } finally {
      setSalvandoEdicao(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const valorNumerico = Number(valorSessao.replace(',', '.'));
    if (
      !nomeCompleto.trim() ||
      Number.isNaN(valorNumerico) ||
      valorNumerico < 0
    ) {
      setErro('Informe o nome completo e um valor de sessão válido.');
      return;
    }

    try {
      setSalvando(true);
      setErro(null);
      setMensagemSucesso(null);

      await cadastrarPaciente({
        nome_completo: nomeCompleto.trim(),
        telefone: telefone.trim() || null,
        tipo_atendimento: tipoAtendimento,
        endereco:
          tipoAtendimento === 'domiciliar' ? endereco.trim() || null : null,
        valor_sessao: valorNumerico,
        ativo: true,
        observacoes: observacoes.trim() || null,
      });

      setNomeCompleto('');
      setTelefone('');
      setEndereco('');
      setValorSessao('');
      setObservacoes('');
      setMensagemSucesso('Paciente cadastrado com sucesso.');

      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao cadastrar paciente.',
      );
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarSessoes(
    paciente: ResumoFinanceiroPaciente,
    tipo: TipoLancamentoSessao,
    quantidade: number,
  ) {
    const baseMs = Date.now();
    for (let i = 0; i < quantidade; i++) {
      if (tipo === 'a_receber') {
        const dataIso = new Date(baseMs + i * 1000).toISOString();
        await registrarAtendimento({
          paciente_id: paciente.id,
          data_hora: dataIso,
          duracao_minutos: 50,
          tipo_atendimento: paciente.tipo_atendimento,
          status: 'realizado',
          valor: paciente.valor_sessao,
          pago: false,
          data_pagamento: null,
          observacoes: null,
        });
      } else {
        await quitarProximaSessaoPendente(paciente);
      }
    }
  }

  async function handleLancamentoFormulario(e: FormEvent) {
    e.preventDefault();
    if (!pacienteSelecionadoLancamento) return;

    try {
      setSalvandoLancamento(true);
      setErro(null);
      setMensagemSucesso(null);

      await adicionarSessoes(
        pacienteSelecionadoLancamento,
        tipoLancamento,
        quantidadeLancamento,
      );

      const rotuloTipo =
        tipoLancamento === 'a_receber' ? 'a receber' : 'paga(s)';
      setMensagemSucesso(
        `${quantidadeLancamento} sessão(ões) ${rotuloTipo} registrada(s) para ${formatarNomeExibicao(pacienteSelecionadoLancamento.nome_completo)}.`,
      );
      setQuantidadeLancamentoTexto('1');
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao registrar sessões.',
      );
    } finally {
      setSalvandoLancamento(false);
    }
  }

  async function handleSessaoAReceber(paciente: ResumoFinanceiroPaciente) {
    try {
      setAcaoFinanceiraId(paciente.id);
      setErro(null);
      setMensagemSucesso(null);

      await adicionarSessoes(paciente, 'a_receber', 1);

      setMensagemSucesso(
        `Sessão a receber adicionada para ${formatarNomeExibicao(paciente.nome_completo)}.`,
      );
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao lançar sessão a receber.',
      );
    } finally {
      setAcaoFinanceiraId(null);
    }
  }

  async function handleSessaoPaga(paciente: ResumoFinanceiroPaciente) {
    try {
      setAcaoFinanceiraId(paciente.id);
      setErro(null);
      setMensagemSucesso(null);

      const eraPendente = Number(paciente.sessoes_a_receber ?? 0) > 0;
      await adicionarSessoes(paciente, 'paga', 1);

      setMensagemSucesso(
        eraPendente
          ? `Uma sessão pendente de ${formatarNomeExibicao(paciente.nome_completo)} foi marcada como paga.`
          : `Sessão paga adicionada para ${formatarNomeExibicao(paciente.nome_completo)}.`,
      );
      await carregarDados();
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao registrar sessão paga.',
      );
    } finally {
      setAcaoFinanceiraId(null);
    }
  }

  const mostrarCadastro = modo === 'cadastro' || modo === 'todos';
  const mostrarFinanceiro = modo === 'financeiro' || modo === 'todos';

  const espacoAureoBase = Math.round(10 * PHI);
  const espacoAureoMaior = Math.round(16 * PHI);
  const larguraCentralAureaPct = `${(100 / PHI).toFixed(1)}%`;

  return (
    <section>
      <div className="page-header">
        <div>
          <h2>
            {modo === 'cadastro'
              ? 'Cadastro de Pacientes'
              : modo === 'financeiro'
                ? 'Controle Financeiro'
                : 'Pacientes e Resumo Financeiro'}
          </h2>
          {mostrarCadastro && (
            <p className="page-subtitle">
              Cadastre pacientes, acompanhe atendimentos domiciliares ou na
              clínica e consulte observações.
            </p>
          )}
        </div>
      </div>

      {mostrarCadastro && !carregando && (
        <div className="summary-grid">
          <div className="summary-box">
            <span className="summary-label">Total Cadastrados</span>
            <span className="summary-value">{resumoCadastro.total}</span>
          </div>
          <div className="summary-box">
            <span className="summary-label">Pacientes Ativos</span>
            <span className="summary-value">{resumoCadastro.ativos}</span>
          </div>
          <div className="summary-box">
            <span className="summary-label">Atendimento Domiciliar</span>
            <span className="summary-value">{resumoCadastro.domiciliares}</span>
          </div>
        </div>
      )}

      {mostrarCadastro && (
        <>
          <form onSubmit={handleSubmit} className="card">
            <h3>Novo Paciente</h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="nome-paciente">Nome completo</label>
                <input
                  id="nome-paciente"
                  type="text"
                  value={nomeCompleto}
                  onChange={(e) => setNomeCompleto(e.target.value)}
                  placeholder="Ex.: Maria Clara Silva"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="telefone-paciente">Telefone</label>
                <input
                  id="telefone-paciente"
                  type="text"
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder="Ex.: (35) 99999-9999"
                />
              </div>

              <div className="field">
                <label htmlFor="tipo-atendimento">Tipo de atendimento</label>
                <select
                  id="tipo-atendimento"
                  value={tipoAtendimento}
                  onChange={(e) =>
                    setTipoAtendimento(e.target.value as TipoAtendimento)
                  }
                >
                  <option value="clinica">Clínica</option>
                  <option value="domiciliar">Domiciliar</option>
                </select>
              </div>

              {tipoAtendimento === 'domiciliar' && (
                <div className="field">
                  <label htmlFor="endereco-paciente">Endereço</label>
                  <input
                    id="endereco-paciente"
                    type="text"
                    value={endereco}
                    onChange={(e) => setEndereco(e.target.value)}
                    placeholder="Rua, número e bairro"
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="valor-sessao">Valor da sessão (R$)</label>
                <input
                  id="valor-sessao"
                  type="text"
                  value={valorSessao}
                  onChange={(e) => setValorSessao(e.target.value)}
                  placeholder="Ex.: 120 ou 120,00"
                  required
                />
              </div>

              <div className="field field-full">
                <label htmlFor="observacoes-paciente">Observações</label>
                <textarea
                  id="observacoes-paciente"
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Detalhes clínicos, histórico, restrições, queixas, evolução..."
                  rows={3}
                />
              </div>
            </div>

            <div className="form-submit-row">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={salvando}
              >
                {salvando ? 'Salvando...' : 'Cadastrar Paciente'}
              </button>
            </div>
          </form>

          {pacienteEditandoId && (
            <form onSubmit={handleSalvarEdicao} className="card card-highlight">
              <h3>Editando: {editNome}</h3>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="edit-nome">Nome completo</label>
                  <input
                    id="edit-nome"
                    type="text"
                    value={editNome}
                    onChange={(e) => setEditNome(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="edit-telefone">Telefone</label>
                  <input
                    id="edit-telefone"
                    type="text"
                    value={editTelefone}
                    onChange={(e) => setEditTelefone(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="edit-tipo">Tipo de atendimento</label>
                  <select
                    id="edit-tipo"
                    value={editTipo}
                    onChange={(e) =>
                      setEditTipo(e.target.value as TipoAtendimento)
                    }
                  >
                    <option value="clinica">Clínica</option>
                    <option value="domiciliar">Domiciliar</option>
                  </select>
                </div>

                {editTipo === 'domiciliar' && (
                  <div className="field">
                    <label htmlFor="edit-endereco">Endereço</label>
                    <input
                      id="edit-endereco"
                      type="text"
                      value={editEndereco}
                      onChange={(e) => setEditEndereco(e.target.value)}
                    />
                  </div>
                )}

                <div className="field">
                  <label htmlFor="edit-valor">Valor da sessão (R$)</label>
                  <input
                    id="edit-valor"
                    type="text"
                    value={editValorSessao}
                    onChange={(e) => setEditValorSessao(e.target.value)}
                    required
                  />
                </div>

                <div className="field field-checkbox">
                  <label>
                    <input
                      type="checkbox"
                      checked={editAtivo}
                      onChange={(e) => setEditAtivo(e.target.checked)}
                    />
                    Paciente ativo
                  </label>
                </div>

                <div className="field field-full">
                  <label htmlFor="edit-observacoes">Observações clínicas</label>
                  <textarea
                    id="edit-observacoes"
                    value={editObservacoes}
                    onChange={(e) => setEditObservacoes(e.target.value)}
                    rows={4}
                  />
                </div>
              </div>

              <div className="actions-group" style={{ marginTop: '14px' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={salvandoEdicao}
                >
                  {salvandoEdicao ? 'Salvando...' : 'Salvar Alterações'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={cancelarEdicao}
                  disabled={salvandoEdicao}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {mensagemSucesso && (
        <div className="alert-success" role="status">
          {mensagemSucesso}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      {mostrarCadastro && (
        <div className="card">
          <div className="card-header-row">
            <h3>Pacientes Cadastrados</h3>
            {pacientesCadastro.length > 0 && (
              <div
                className="actions-group"
                style={{ flexWrap: 'wrap', gap: '8px' }}
              >
                <select
                  aria-label="Filtrar por status"
                  value={filtroStatus}
                  onChange={(e) =>
                    setFiltroStatus(e.target.value as FiltroStatusPaciente)
                  }
                >
                  <option value="todos">Status: Todos</option>
                  <option value="ativos">Ativos</option>
                  <option value="inativos">Inativos</option>
                </select>
                <select
                  aria-label="Filtrar por tipo de atendimento"
                  value={filtroTipo}
                  onChange={(e) =>
                    setFiltroTipo(e.target.value as FiltroTipoPaciente)
                  }
                >
                  <option value="todos">Tipo: Todos</option>
                  <option value="clinica">Clínica</option>
                  <option value="domiciliar">Domiciliar</option>
                </select>
                <div className="search-box">
                  <input
                    type="search"
                    value={buscaPaciente}
                    onChange={(e) => setBuscaPaciente(e.target.value)}
                    placeholder="Buscar por nome, telefone ou tipo..."
                    aria-label="Buscar paciente"
                  />
                </div>
              </div>
            )}
          </div>

          {carregando ? (
            <p>Carregando pacientes...</p>
          ) : pacientesCadastro.length === 0 ? (
            <p>Nenhum paciente cadastrado ainda.</p>
          ) : pacientesFiltrados.length === 0 ? (
            <p>
              Nenhum paciente encontrado com os filtros atuais
              {buscaPaciente ? ` (“${buscaPaciente}”)` : ''}.
            </p>
          ) : (
            <>
              <div className="patient-cards-mobile">
                {pacientesFiltrados.map((p) => {
                  const linkZap = montarLinkWhatsApp(p.telefone, p.nome_completo);
                  return (
                    <article key={p.id} className="patient-item-card">
                      <div className="patient-item-top">
                        <div>
                          <strong className="patient-item-name">
                            {formatarNomeExibicao(p.nome_completo)}
                          </strong>
                          <span className="patient-item-meta">
                            {formatarTipoAtendimento(p.tipo_atendimento)} •{' '}
                            {p.telefone || 'Sem telefone'}
                          </span>
                        </div>
                        <span
                          className={`badge ${
                            p.ativo ? 'badge-realizado' : 'badge-cancelado'
                          }`}
                        >
                          {p.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </div>

                      <div className="patient-item-details">
                        <span>
                          <strong>Sessão:</strong> {formatarMoeda(p.valor_sessao)}
                        </span>
                        {p.tipo_atendimento === 'domiciliar' && p.endereco && (
                          <span>
                            <strong>Endereço:</strong> {p.endereco}
                          </span>
                        )}
                        {p.observacoes && (
                          <p className="patient-item-obs">{p.observacoes}</p>
                        )}
                      </div>

                      <div className="actions-group">
                        <button
                          type="button"
                          className="btn patient-item-btn"
                          onClick={() => iniciarEdicao(p)}
                        >
                          Editar / Ver Obs.
                        </button>
                        {linkZap && (
                          <a
                            href={linkZap}
                            target="_blank"
                            rel="noreferrer"
                            className="btn"
                            style={{ textDecoration: 'none' }}
                          >
                            WhatsApp
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="table-wrap patient-table-desktop">
                <table>
                  <thead>
                    <tr>
                      <th>Paciente</th>
                      <th>Telefone</th>
                      <th>Tipo</th>
                      <th>Valor Sessão</th>
                      <th>Status</th>
                      <th>Observações</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pacientesFiltrados.map((p) => {
                      const linkZap = montarLinkWhatsApp(
                        p.telefone,
                        p.nome_completo,
                      );
                      return (
                        <tr key={p.id}>
                          <td>
                            <strong>
                              {formatarNomeExibicao(p.nome_completo)}
                            </strong>
                          </td>
                          <td>{p.telefone || '—'}</td>
                          <td>{formatarTipoAtendimento(p.tipo_atendimento)}</td>
                          <td>{formatarMoeda(p.valor_sessao)}</td>
                          <td>
                            <span
                              className={`badge ${
                                p.ativo ? 'badge-realizado' : 'badge-cancelado'
                              }`}
                            >
                              {p.ativo ? 'Ativo' : 'Inativo'}
                            </span>
                          </td>
                          <td>{p.observacoes || '—'}</td>
                          <td>
                            <div className="actions-group">
                              <button
                                type="button"
                                className="btn"
                                onClick={() => iniciarEdicao(p)}
                              >
                                Editar / Ver Obs.
                              </button>
                              {linkZap && (
                                <a
                                  href={linkZap}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn"
                                  style={{ textDecoration: 'none' }}
                                >
                                  WhatsApp
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {mostrarFinanceiro && (
        <>
          {!carregando && pacientesResumo.length > 0 && (
            <>
              <form
                onSubmit={handleLancamentoFormulario}
                className="card"
                style={{ padding: `${espacoAureoBase}px` }}
              >
                <h3 style={{ textAlign: 'center', marginTop: 0 }}>
                  Lançamento Rápido de Sessões
                </h3>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="fin-paciente">Paciente</label>
                    <select
                      id="fin-paciente"
                      value={pacienteLancamentoId}
                      onChange={(e) => setPacienteLancamentoId(e.target.value)}
                    >
                      {pacientesResumo.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatarNomeExibicao(p.nome_completo)} (
                          {formatarMoeda(p.valor_sessao)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="fin-tipo">Situação da sessão</label>
                    <select
                      id="fin-tipo"
                      value={tipoLancamento}
                      onChange={(e) =>
                        setTipoLancamento(
                          e.target.value as TipoLancamentoSessao,
                        )
                      }
                    >
                      <option value="a_receber">A Receber (Pendente)</option>
                      <option value="paga">Sessão Paga</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="fin-qtd">Quantidade de sessões</label>
                    <input
                      id="fin-qtd"
                      type="number"
                      min={1}
                      max={50}
                      value={quantidadeLancamentoTexto}
                      onChange={(e) =>
                        setQuantidadeLancamentoTexto(e.target.value)
                      }
                    />
                  </div>

                  <div className="field">
                    <label>Valor estimado do lançamento</label>
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg, #f8fafc)',
                        border: '1px solid var(--border, #e2e8f0)',
                        fontWeight: 600,
                        textAlign: 'center',
                      }}
                    >
                      {pacienteSelecionadoLancamento
                        ? formatarMoeda(
                            pacienteSelecionadoLancamento.valor_sessao *
                              quantidadeLancamento,
                          )
                        : formatarMoeda(0)}
                    </div>
                  </div>
                </div>

                <div
                  className="form-submit-row"
                  style={{ display: 'flex', justifyContent: 'center' }}
                >
                  <button
                    type="submit"
                    className={`btn ${
                      tipoLancamento === 'paga' ? 'btn-success' : 'btn-primary'
                    }`}
                    style={{
                      minWidth: isMobile ? larguraCentralAureaPct : '260px',
                    }}
                    disabled={
                      salvandoLancamento || !pacienteSelecionadoLancamento
                    }
                  >
                    {salvandoLancamento
                      ? 'Registrando...'
                      : tipoLancamento === 'paga'
                        ? `Registrar ${quantidadeLancamento} Sessão(ões) Paga(s)`
                        : `Registrar ${quantidadeLancamento} Sessão(ões) a Receber`}
                  </button>
                </div>
              </form>

              <div
                className="summary-grid"
                style={
                  isMobile
                    ? {
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        gap: `${espacoAureoBase}px`,
                      }
                    : { gap: `${espacoAureoBase}px` }
                }
              >
                <div className="summary-box" style={{ textAlign: 'center' }}>
                  <span className="summary-label">Sessões Realizadas</span>
                  <span className="summary-value">
                    {totaisGerais.realizadas}
                  </span>
                </div>
                <div className="summary-box" style={{ textAlign: 'center' }}>
                  <span className="summary-label">Sessões Pagas</span>
                  <span className="summary-value">{totaisGerais.pagas}</span>
                </div>
                <div className="summary-box" style={{ textAlign: 'center' }}>
                  <span className="summary-label">A Receber (Qtd)</span>
                  <span className="summary-value">
                    {totaisGerais.aReceberQtd}
                  </span>
                </div>
                <div className="summary-box" style={{ textAlign: 'center' }}>
                  <span className="summary-label">Valor Recebido</span>
                  <span className="summary-value">
                    {formatarMoeda(totaisGerais.valorRecebido)}
                  </span>
                </div>
                <div
                  className="summary-box"
                  style={
                    isMobile
                      ? {
                          gridColumn: '1 / -1',
                          width: larguraCentralAureaPct,
                          justifySelf: 'center',
                          textAlign: 'center',
                        }
                      : { textAlign: 'center' }
                  }
                >
                  <span className="summary-label">Valor a Receber</span>
                  <span className="summary-value">
                    {formatarMoeda(totaisGerais.valorAReceber)}
                  </span>
                </div>
              </div>
            </>
          )}

          {carregando ? (
            <div className="card">Carregando financeiro...</div>
          ) : pacientesResumo.length === 0 ? (
            <div className="card">Nenhum paciente cadastrado ainda.</div>
          ) : (
            <div className="card" style={{ padding: `${espacoAureoBase}px` }}>
              <div
                className="card-header-row"
                style={{
                  marginBottom: `${espacoAureoBase}px`,
                  justifyContent: 'space-between',
                }}
              >
                <h3 style={{ margin: 0 }}>Detalhamento de Sessões</h3>
                {pacientesResumo.length > 1 && (
                  <div className="search-box">
                    <input
                      type="search"
                      value={buscaFinanceiro}
                      onChange={(e) => setBuscaFinanceiro(e.target.value)}
                      placeholder="Buscar paciente..."
                      aria-label="Buscar paciente no financeiro"
                    />
                  </div>
                )}
              </div>

              {resumoFiltrados.length === 0 ? (
                <p style={{ textAlign: 'center' }}>
                  Nenhum paciente encontrado para &ldquo;{buscaFinanceiro}
                  &rdquo;.
                </p>
              ) : isMobile ? (
                <div style={{ display: 'grid', gap: `${espacoAureoBase}px` }}>
                  {resumoFiltrados.map((p) => {
                    const ocupada = acaoFinanceiraId === p.id;
                    return (
                      <article
                        key={p.id}
                        style={{
                          padding: `${espacoAureoBase}px`,
                          borderRadius: '12px',
                          border: '1px solid var(--border, #e2e8f0)',
                          backgroundColor: 'var(--bg, #f8fafc)',
                        }}
                      >
                        <div
                          style={{
                            marginBottom: '10px',
                            textAlign: 'center',
                          }}
                        >
                          <strong
                            style={{ display: 'block', fontSize: '1rem' }}
                          >
                            {formatarNomeExibicao(p.nome_completo)}
                          </strong>
                          <span
                            style={{
                              fontSize: '0.82rem',
                              color: 'var(--muted, #64748b)',
                            }}
                          >
                            {formatarTipoAtendimento(p.tipo_atendimento)} •{' '}
                            {formatarMoeda(p.valor_sessao)} / sessão
                          </span>
                        </div>

                        <p
                          style={{
                            margin: '0 0 10px',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            backgroundColor: '#ffffff',
                            border: '1px solid var(--border, #e2e8f0)',
                            fontSize: '0.85rem',
                            fontWeight: 500,
                            textAlign: 'center',
                          }}
                        >
                          {descreverSessoesPaciente(p)}
                        </p>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-around',
                            gap: '8px',
                            fontSize: '0.86rem',
                            marginBottom: `${espacoAureoBase}px`,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>
                            <strong>Recebido:</strong>{' '}
                            {formatarMoeda(p.valor_recebido)}
                          </span>
                          <span>
                            <strong>A Receber:</strong>{' '}
                            {formatarMoeda(p.valor_a_receber)}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: '10px',
                          }}
                        >
                          <button
                            type="button"
                            className="btn"
                            style={{ width: '100%', margin: 0 }}
                            disabled={ocupada}
                            onClick={() => void handleSessaoAReceber(p)}
                          >
                            {ocupada ? 'Salvando...' : '+ 1 A Receber'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-success"
                            style={{ width: '100%', margin: 0 }}
                            disabled={ocupada}
                            onClick={() => void handleSessaoPaga(p)}
                          >
                            {ocupada ? 'Salvando...' : '+ 1 Paga'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Paciente</th>
                        <th>Tipo</th>
                        <th>Valor Sessão</th>
                        <th>Descrição das Sessões</th>
                        <th>Recebido</th>
                        <th>A Receber</th>
                        <th>Ação Rápida</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resumoFiltrados.map((p) => {
                        const ocupada = acaoFinanceiraId === p.id;
                        return (
                          <tr key={p.id}>
                            <td>
                              <strong>
                                {formatarNomeExibicao(p.nome_completo)}
                              </strong>
                            </td>
                            <td>{formatarTipoAtendimento(p.tipo_atendimento)}</td>
                            <td>{formatarMoeda(p.valor_sessao)}</td>
                            <td>{descreverSessoesPaciente(p)}</td>
                            <td>{formatarMoeda(p.valor_recebido)}</td>
                            <td>{formatarMoeda(p.valor_a_receber)}</td>
                            <td>
                              <div className="actions-group">
                                <button
                                  type="button"
                                  className="btn"
                                  disabled={ocupada}
                                  onClick={() => void handleSessaoAReceber(p)}
                                >
                                  {ocupada ? 'Salvando...' : '+ 1 A Receber'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-success"
                                  disabled={ocupada}
                                  onClick={() => void handleSessaoPaga(p)}
                                >
                                  {ocupada ? 'Salvando...' : '+ 1 Paga'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {!carregando && pacientesResumo.length > 0 && (
            <div
              className="card"
              style={{
                padding: `${espacoAureoBase}px`,
                marginTop: `${espacoAureoMaior}px`,
              }}
            >
              <h3 style={{ marginTop: 0 }}>
                Como Funciona o Controle de Sessões
              </h3>
              <p style={{ marginTop: 0, marginBottom: '6px' }}>
                Use o <strong>Lançamento Rápido</strong> para registrar várias
                sessões de uma vez ou os botões <strong>+ 1 A Receber</strong> e{' '}
                <strong>+ 1 Paga</strong> diretamente no paciente.
              </p>
              <p style={{ marginBottom: 0, color: 'var(--muted)' }}>
                Ao clicar em <strong>+ 1 Paga</strong> quando houver sessão
                pendente, o sistema quita automaticamente a pendência em aberto
                antes de lançar uma sessão paga extra.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
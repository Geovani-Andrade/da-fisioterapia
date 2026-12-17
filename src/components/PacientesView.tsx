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

interface PacientesViewProps {
  modo?: ModoPacientesView;
}

const BREAKPOINT_MOBILE = 820;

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
  const [buscaFinanceiro, setBuscaFinanceiro] = useState('');
  const [acaoFinanceiraId, setAcaoFinanceiraId] = useState<string | null>(null);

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
    if (!termo) return pacientesCadastro;

    return pacientesCadastro.filter((p) => {
      const nome = p.nome_completo.toLowerCase();
      const tel = (p.telefone ?? '').toLowerCase();
      const tipo = formatarTipoAtendimento(p.tipo_atendimento).toLowerCase();
      return nome.includes(termo) || tel.includes(termo) || tipo.includes(termo);
    });
  }, [pacientesCadastro, buscaPaciente]);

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

  async function handleSessaoAReceber(paciente: ResumoFinanceiroPaciente) {
    try {
      setAcaoFinanceiraId(paciente.id);
      setErro(null);
      setMensagemSucesso(null);
      const agoraIso = new Date().toISOString();

      await registrarAtendimento({
        paciente_id: paciente.id,
        data_hora: agoraIso,
        duracao_minutos: 50,
        tipo_atendimento: paciente.tipo_atendimento,
        status: 'realizado',
        valor: paciente.valor_sessao,
        pago: false,
        data_pagamento: null,
        observacoes: null,
      });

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
      const resultado = await quitarProximaSessaoPendente(paciente);
      setMensagemSucesso(
        resultado === 'quitada'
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
              Cadastre pacientes, acompanhe atendimentos domiciliares ou na clínica e consulte observações.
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
              <div className="search-box">
                <input
                  type="search"
                  value={buscaPaciente}
                  onChange={(e) => setBuscaPaciente(e.target.value)}
                  placeholder="Buscar por nome, telefone ou tipo..."
                  aria-label="Buscar paciente"
                />
              </div>
            )}
          </div>

          {carregando ? (
            <p>Carregando pacientes...</p>
          ) : pacientesCadastro.length === 0 ? (
            <p>Nenhum paciente cadastrado ainda.</p>
          ) : pacientesFiltrados.length === 0 ? (
            <p>Nenhum paciente encontrado para &ldquo;{buscaPaciente}&rdquo;.</p>
          ) : (
            <>
              {/* Visualização em cards no celular */}
              <div className="patient-cards-mobile">
                {pacientesFiltrados.map((p) => (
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

                    <button
                      type="button"
                      className="btn patient-item-btn"
                      onClick={() => iniciarEdicao(p)}
                    >
                      Editar / Ver Obs.
                    </button>
                  </article>
                ))}
              </div>

              {/* Visualização em tabela no computador */}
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
                    {pacientesFiltrados.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <strong>{formatarNomeExibicao(p.nome_completo)}</strong>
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
                          <button
                            type="button"
                            className="btn"
                            onClick={() => iniciarEdicao(p)}
                          >
                            Editar / Ver Obs.
                          </button>
                        </td>
                      </tr>
                    ))}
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
            <div
              className="summary-grid"
              style={
                isMobile
                  ? { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px' }
                  : undefined
              }
            >
              <div className="summary-box">
                <span className="summary-label">Realizadas</span>
                <span className="summary-value">{totaisGerais.realizadas}</span>
              </div>
              <div className="summary-box">
                <span className="summary-label">Pagas</span>
                <span className="summary-value">{totaisGerais.pagas}</span>
              </div>
              <div className="summary-box">
                <span className="summary-label">A Receber</span>
                <span className="summary-value">{totaisGerais.aReceberQtd}</span>
              </div>
              <div className="summary-box">
                <span className="summary-label">Recebido</span>
                <span className="summary-value">
                  {formatarMoeda(totaisGerais.valorRecebido)}
                </span>
              </div>
              <div
                className="summary-box"
                style={isMobile ? { gridColumn: '1 / -1' } : undefined}
              >
                <span className="summary-label">Valor a Receber</span>
                <span className="summary-value">
                  {formatarMoeda(totaisGerais.valorAReceber)}
                </span>
              </div>
            </div>
          )}

          {carregando ? (
            <div className="card">Carregando financeiro...</div>
          ) : pacientesResumo.length === 0 ? (
            <div className="card">Nenhum paciente cadastrado ainda.</div>
          ) : (
            <div className="card">
              <div className="card-header-row" style={{ marginBottom: '14px' }}>
                <h3 style={{ margin: 0 }}>Sessões por Paciente</h3>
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
                <p>
                  Nenhum paciente encontrado para &ldquo;{buscaFinanceiro}&rdquo;.
                </p>
              ) : isMobile ? (
                <div style={{ display: 'grid', gap: '12px' }}>
                  {resumoFiltrados.map((p) => {
                    const ocupada = acaoFinanceiraId === p.id;
                    return (
                      <article
                        key={p.id}
                        style={{
                          padding: '14px',
                          borderRadius: '12px',
                          border: '1px solid var(--border, #e2e8f0)',
                          backgroundColor: 'var(--bg, #f8fafc)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: '8px',
                            marginBottom: '10px',
                          }}
                        >
                          <div>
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
                        </div>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                            gap: '8px',
                            marginBottom: '10px',
                            textAlign: 'center',
                          }}
                        >
                          <div
                            style={{
                              padding: '8px 6px',
                              borderRadius: '8px',
                              backgroundColor: '#ffffff',
                              border: '1px solid var(--border, #e2e8f0)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '0.72rem',
                                color: 'var(--muted, #64748b)',
                              }}
                            >
                              Realizadas
                            </div>
                            <strong style={{ fontSize: '0.98rem' }}>
                              {p.total_sessoes_realizadas}
                            </strong>
                          </div>
                          <div
                            style={{
                              padding: '8px 6px',
                              borderRadius: '8px',
                              backgroundColor: '#ffffff',
                              border: '1px solid var(--border, #e2e8f0)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '0.72rem',
                                color: 'var(--muted, #64748b)',
                              }}
                            >
                              Pagas
                            </div>
                            <strong style={{ fontSize: '0.98rem' }}>
                              {p.sessoes_pagas}
                            </strong>
                          </div>
                          <div
                            style={{
                              padding: '8px 6px',
                              borderRadius: '8px',
                              backgroundColor: '#ffffff',
                              border: '1px solid var(--border, #e2e8f0)',
                            }}
                          >
                            <div
                              style={{
                                fontSize: '0.72rem',
                                color: 'var(--muted, #64748b)',
                              }}
                            >
                              A Receber
                            </div>
                            <strong style={{ fontSize: '0.98rem' }}>
                              {p.sessoes_a_receber}
                            </strong>
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: '8px',
                            fontSize: '0.86rem',
                            marginBottom: '12px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span>
                            <strong>Recebido:</strong>{' '}
                            {formatarMoeda(p.valor_recebido)}
                          </span>
                          <span>
                            <strong>Em aberto:</strong>{' '}
                            {formatarMoeda(p.valor_a_receber)}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: '8px',
                          }}
                        >
                          <button
                            type="button"
                            className="btn"
                            style={{ width: '100%', margin: 0 }}
                            disabled={ocupada}
                            onClick={() => void handleSessaoAReceber(p)}
                          >
                            {ocupada ? 'Salvando...' : '+ A Receber'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-success"
                            style={{ width: '100%', margin: 0 }}
                            disabled={ocupada}
                            onClick={() => void handleSessaoPaga(p)}
                          >
                            {ocupada ? 'Salvando...' : '+ Paga'}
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
                        <th>Realizadas</th>
                        <th>Pagas</th>
                        <th>A Receber</th>
                        <th>Recebido</th>
                        <th>Valor a Receber</th>
                        <th>Adicionar Sessão</th>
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
                            <td>{p.total_sessoes_realizadas}</td>
                            <td>{p.sessoes_pagas}</td>
                            <td>{p.sessoes_a_receber}</td>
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
                                  {ocupada ? 'Salvando...' : '+ A Receber'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-success"
                                  disabled={ocupada}
                                  onClick={() => void handleSessaoPaga(p)}
                                >
                                  {ocupada ? 'Salvando...' : '+ Paga'}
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
        </>
      )}
    </section>
  );
}
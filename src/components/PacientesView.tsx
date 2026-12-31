import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  atualizarPaciente,
  cadastrarPaciente,
  listarAtendimentosMes,
  listarFisioterapeutas,
  listarPacientes,
  listarPendenciasFinanceiras,
  listarResumoFinanceiroPacientes,
  quitarProximaSessaoPendente,
  registrarAtendimento,
  type AtendimentoAgenda,
  type FisioterapeutaOpcao,
  type PendenciaFinanceira,
} from '../services/clinicaService';
import { formatarCpfCnpj, validarCpfCnpj } from '../utils/documento';
import { traduzirErro } from '../utils/erros';
import { formatarWhatsApp, validarWhatsApp } from '../utils/whatsapp';
import {
  ENDERECO_VAZIO,
  enderecoParaExibir,
  linkMapa,
  montarEndereco,
  validarEnderecoDomiciliar,
  type EnderecoPartes,
} from '../utils/endereco';
import { useRascunhoFormulario } from '../utils/rascunho';
import { CamposEndereco } from './CamposEndereco';
import type {
  Paciente,
  ResumoFinanceiroPaciente,
  TipoAtendimento,
} from '../types/clinica';

type ModoPacientesView = 'cadastro' | 'financeiro' | 'todos';
type TipoLancamentoSessao = 'a_receber' | 'paga';
type FiltroPaciente = 'todos' | 'ativos' | 'domiciliar' | 'saldo';

interface PacientesViewProps {
  modo?: ModoPacientesView;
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
  const msg = `Olá, ${formatarNomeExibicao(nome)}! Tudo bem? Aqui é da Viver Melhor Fisioterapia.`;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(msg)}`;
}

function montarLinkWhatsAppCobranca(
  telefone: string | null | undefined,
  nome: string,
  valorAberto: number,
): string | null {
  if (!telefone) return null;
  let digitos = telefone.replace(/\D/g, '');
  if (digitos.length < 10) return null;
  if (!digitos.startsWith('55')) digitos = `55${digitos}`;
  const primeiroNome = formatarNomeExibicao(nome).split(/\s+/)[0];
  const msg =
    `Olá, ${primeiroNome}! Tudo bem? Aqui é da Viver Melhor Fisioterapia. ` +
    `Passando para lembrar que há ${formatarMoeda(valorAberto)} em aberto ` +
    `das sessões. Qualquer dúvida me chama por aqui. Obrigado!`;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(msg)}`;
}

function formatarMesAno(ano: number, mesIndexZero: number): string {
  return new Date(ano, mesIndexZero, 1).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });
}

function diasDesde(dataIso: string): number | null {
  const ms = Date.now() - new Date(dataIso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  return Math.floor(ms / (1000 * 60 * 60 * 24));
}

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function iniciaisPaciente(nome: string): string {
  const partes = formatarNomeExibicao(nome).split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function descreverSessoesPaciente(p: ResumoFinanceiroPaciente): string {
  const realizadas = Number(p.total_sessoes_realizadas ?? 0);
  const pagas = Number(p.sessoes_pagas ?? 0);
  const aReceber = Number(p.sessoes_a_receber ?? 0);
  return `${realizadas} realizada(s) • ${pagas} paga(s) • ${aReceber} a receber`;
}

export function PacientesView({ modo = 'todos' }: PacientesViewProps) {
  const [pacientesResumo, setPacientesResumo] = useState<
    ResumoFinanceiroPaciente[]
  >([]);
  const [pacientesCadastro, setPacientesCadastro] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagemSucesso, setMensagemSucesso] = useState<string | null>(null);

  const [buscaPaciente, setBuscaPaciente] = useState('');
  const [filtroPaciente, setFiltroPaciente] =
    useState<FiltroPaciente>('todos');
  const [mostrarFormNovo, setMostrarFormNovo] = useState(false);
  const [avisoDuplicado, setAvisoDuplicado] = useState<string | null>(null);

  const [buscaFinanceiro, setBuscaFinanceiro] = useState('');
  const [acaoFinanceiraId, setAcaoFinanceiraId] = useState<string | null>(null);
  const [mostrarFormLancamento, setMostrarFormLancamento] = useState(false);
  const [mesFinanceiro, setMesFinanceiro] = useState(() => {
    const agora = new Date();
    return { ano: agora.getFullYear(), mes: agora.getMonth() };
  });
  const [atendimentosMes, setAtendimentosMes] = useState<AtendimentoAgenda[]>(
    [],
  );
  const [carregandoMes, setCarregandoMes] = useState(false);
  const [erroMes, setErroMes] = useState<string | null>(null);
  const [pendencias, setPendencias] = useState<PendenciaFinanceira[]>([]);

  // Lançamento rápido em lote/formulário
  const [pacienteLancamentoId, setPacienteLancamentoId] = useState('');
  const [tipoLancamento, setTipoLancamento] =
    useState<TipoLancamentoSessao>('a_receber');
  const [quantidadeLancamentoTexto, setQuantidadeLancamentoTexto] =
    useState('1');
  const [salvandoLancamento, setSalvandoLancamento] = useState(false);

  // Fisioterapeutas da plataforma (para o campo de responsável no cadastro)
  const [fisioterapeutas, setFisioterapeutas] = useState<
    FisioterapeutaOpcao[]
  >([]);

  // Formulário de novo paciente
  const [nomeCompleto, setNomeCompleto] = useState('');
  const [telefone, setTelefone] = useState('');
  const [fisioterapeutaId, setFisioterapeutaId] = useState('');
  const [cpfCnpj, setCpfCnpj] = useState('');
  const [tipoAtendimento, setTipoAtendimento] =
    useState<TipoAtendimento>('clinica');
  const [enderecoPartes, setEnderecoPartes] =
    useState<EnderecoPartes>(ENDERECO_VAZIO);
  const [valorSessao, setValorSessao] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);

  // Rascunho automático do cadastro: o que foi digitado fica guardado no
  // aparelho e volta se a pessoa sair para outro app ou recarregar.
  // Só apaga depois de cadastrar com sucesso (ou no botão limpar).
  const rascunhoNovoPaciente = useRascunhoFormulario(
    'rascunho-novo-paciente',
    {
      nomeCompleto,
      telefone,
      fisioterapeutaId,
      cpfCnpj,
      tipoAtendimento,
      enderecoPartes,
      valorSessao,
      observacoes,
    },
    (r) => {
      if (typeof r.nomeCompleto === 'string') setNomeCompleto(r.nomeCompleto);
      if (typeof r.telefone === 'string') setTelefone(r.telefone);
      if (typeof r.fisioterapeutaId === 'string')
        setFisioterapeutaId(r.fisioterapeutaId);
      if (typeof r.cpfCnpj === 'string') setCpfCnpj(r.cpfCnpj);
      if (r.tipoAtendimento === 'clinica' || r.tipoAtendimento === 'domiciliar')
        setTipoAtendimento(r.tipoAtendimento);
      if (r.enderecoPartes && typeof r.enderecoPartes === 'object')
        setEnderecoPartes({ ...ENDERECO_VAZIO, ...r.enderecoPartes });
      if (typeof r.valorSessao === 'string') setValorSessao(r.valorSessao);
      if (typeof r.observacoes === 'string') setObservacoes(r.observacoes);
    },
  );

  function limparRascunhoNovoPaciente() {
    rascunhoNovoPaciente.limpar();
    setNomeCompleto('');
    setTelefone('');
    setCpfCnpj('');
    setTipoAtendimento('clinica');
    setEnderecoPartes(ENDERECO_VAZIO);
    setValorSessao('');
    setObservacoes('');
    setAvisoDuplicado(null);
  }

  // Edição de paciente existente
  const [pacienteEditandoId, setPacienteEditandoId] = useState<string | null>(
    null,
  );
  const [editNome, setEditNome] = useState('');
  const [editTelefone, setEditTelefone] = useState('');
  const [editFisioterapeutaId, setEditFisioterapeutaId] = useState('');
  // Vínculo já gravado no paciente em edição: se a fisio atual não estiver na
  // lista (ex.: permissão de leitura de perfis), a opção continua no select
  // com o nome gravado, para salvar sem perder o vínculo.
  const [editFisioGravada, setEditFisioGravada] = useState<{
    id: string;
    nome: string | null;
    whatsapp: string | null;
  } | null>(null);
  const [editCpfCnpj, setEditCpfCnpj] = useState('');
  const [editTipo, setEditTipo] = useState<TipoAtendimento>('clinica');
  const [editEnderecoPartes, setEditEnderecoPartes] =
    useState<EnderecoPartes>(ENDERECO_VAZIO);
  // Endereço antigo em texto único, mostrado na edição para a equipe
  // passar para os campos separados sem perder o que já estava gravado.
  const [editEnderecoAntigo, setEditEnderecoAntigo] = useState('');
  const [editValorSessao, setEditValorSessao] = useState('');
  const [editObservacoes, setEditObservacoes] = useState('');
  const [editAtivo, setEditAtivo] = useState(true);
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);

  async function carregarDados(): Promise<ResumoFinanceiroPaciente[]> {
    try {
      setCarregando(true);
      setErro(null);
      const [listaResumo, listaCompleta] = await Promise.all([
        listarResumoFinanceiroPacientes(),
        listarPacientes(),
      ]);
      if (modo !== 'cadastro') {
        // Idade das pendências é complemento: se falhar, a tela segue sem ela.
        setPendencias(await listarPendenciasFinanceiras().catch(() => []));
      }
      setPacientesResumo(listaResumo);
      setPacientesCadastro(listaCompleta);
      if (listaResumo.length > 0) {
        setPacienteLancamentoId((atual) =>
          atual && listaResumo.some((item) => item.id === atual)
            ? atual
            : listaResumo[0].id,
        );
      }
      return listaResumo;
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao carregar pacientes.',
      );
      return [];
    } finally {
      setCarregando(false);
    }
  }

  async function carregarMes(ano: number, mes: number) {
    try {
      setCarregandoMes(true);
      setErroMes(null);
      setAtendimentosMes(await listarAtendimentosMes(ano, mes));
    } catch (err) {
      setErroMes(
        err instanceof Error ? err.message : 'Erro ao carregar o mês.',
      );
    } finally {
      setCarregandoMes(false);
    }
  }

  useEffect(() => {
    if (modo === 'cadastro') return;
    void carregarMes(mesFinanceiro.ano, mesFinanceiro.mes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesFinanceiro, modo]);

  useEffect(() => {
    void carregarDados();
  }, []);

  // Fisios só são necessárias no modo cadastro; o Financeiro fica intacto.
  useEffect(() => {
    if (modo === 'financeiro') return;
    let ativo = true;
    void listarFisioterapeutas().then((lista) => {
      if (!ativo) return;
      setFisioterapeutas(lista);
      // Com uma única fisio (hoje, a Debora), ela já vem selecionada no
      // novo paciente, igual ao cadastro feito pelo próprio paciente.
      if (lista.length === 1) {
        setFisioterapeutaId((atual) => atual || lista[0].id);
      }
    });
    return () => {
      ativo = false;
    };
  }, [modo]);

  // Monta os três campos do vínculo a partir da fisio escolhida no select.
  // "Sem fisio" (id vazio) zera os três; fisio fora da lista mas já gravada
  // no paciente mantém o vínculo como estava.
  function camposFisioResponsavel(
    idSelecionado: string,
    gravada?: { id: string; nome: string | null; whatsapp: string | null } | null,
  ): {
    fisioterapeuta_id: string | null;
    fisioterapeuta_nome: string | null;
    fisioterapeuta_whatsapp: string | null;
  } {
    if (!idSelecionado) {
      return {
        fisioterapeuta_id: null,
        fisioterapeuta_nome: null,
        fisioterapeuta_whatsapp: null,
      };
    }
    const fisio = fisioterapeutas.find((f) => f.id === idSelecionado);
    if (fisio) {
      return {
        fisioterapeuta_id: fisio.id,
        fisioterapeuta_nome: fisio.nome,
        fisioterapeuta_whatsapp: fisio.telefone,
      };
    }
    if (gravada && gravada.id === idSelecionado) {
      return {
        fisioterapeuta_id: gravada.id,
        fisioterapeuta_nome: gravada.nome,
        fisioterapeuta_whatsapp: gravada.whatsapp,
      };
    }
    return {
      fisioterapeuta_id: null,
      fisioterapeuta_nome: null,
      fisioterapeuta_whatsapp: null,
    };
  }

  const resumoPorId = useMemo(() => {
    const mapa = new Map<string, ResumoFinanceiroPaciente>();
    for (const item of pacientesResumo) mapa.set(item.id, item);
    return mapa;
  }, [pacientesResumo]);

  const pacientesFiltrados = useMemo(() => {
    const termo = normalizarTexto(buscaPaciente);
    const termoDigitos = buscaPaciente.replace(/\D/g, '');

    return pacientesCadastro.filter((p) => {
      if (filtroPaciente === 'ativos' && !p.ativo) return false;
      if (filtroPaciente === 'domiciliar' && p.tipo_atendimento !== 'domiciliar') {
        return false;
      }
      if (filtroPaciente === 'saldo') {
        const saldo = Number(resumoPorId.get(p.id)?.valor_a_receber ?? 0);
        if (!(saldo > 0)) return false;
      }

      if (!termo && !termoDigitos) return true;
      if (termo && normalizarTexto(p.nome_completo).includes(termo)) {
        return true;
      }
      if (termoDigitos) {
        const telDigitos = (p.telefone ?? '').replace(/\D/g, '');
        if (telDigitos.includes(termoDigitos)) return true;
      }
      return false;
    });
  }, [pacientesCadastro, buscaPaciente, filtroPaciente, resumoPorId]);

  const resumoCadastro = useMemo(() => {
    const total = pacientesCadastro.length;
    const ativos = pacientesCadastro.filter((p) => p.ativo).length;
    const domiciliares = pacientesCadastro.filter(
      (p) => p.tipo_atendimento === 'domiciliar',
    ).length;
    return { total, ativos, domiciliares };
  }, [pacientesCadastro]);


  const devedores = useMemo(() => {
    return pacientesResumo
      .filter((item) => Number(item.valor_a_receber ?? 0) > 0)
      .sort(
        (a, b) =>
          Number(b.valor_a_receber ?? 0) - Number(a.valor_a_receber ?? 0),
      );
  }, [pacientesResumo]);

  const pendenciaMaisAntigaPorPaciente = useMemo(() => {
    const mapa = new Map<string, PendenciaFinanceira>();
    // pendencias já vêm da mais antiga para a mais nova
    for (const pendencia of pendencias) {
      if (!mapa.has(pendencia.paciente_id)) {
        mapa.set(pendencia.paciente_id, pendencia);
      }
    }
    return mapa;
  }, [pendencias]);

  const telefonePorPaciente = useMemo(() => {
    const mapa = new Map<string, string | null>();
    for (const item of pacientesCadastro) mapa.set(item.id, item.telefone);
    return mapa;
  }, [pacientesCadastro]);

  const termoBuscaFinanceiro = normalizarTexto(buscaFinanceiro);

  const resultadosBuscaFinanceiro = useMemo(() => {
    if (!termoBuscaFinanceiro) return [];
    const encontrados = pacientesResumo.filter((item) =>
      normalizarTexto(item.nome_completo).includes(termoBuscaFinanceiro),
    );
    return encontrados.sort((a, b) => {
      const saldoA = Number(a.valor_a_receber ?? 0);
      const saldoB = Number(b.valor_a_receber ?? 0);
      if (saldoB !== saldoA) return saldoB - saldoA;
      return a.nome_completo.localeCompare(b.nome_completo, 'pt-BR');
    });
  }, [pacientesResumo, termoBuscaFinanceiro]);

  const totaisMes = useMemo(() => {
    const agora = Date.now();
    let recebido = 0;
    let aReceber = 0;
    let sessoes = 0;
    for (const atendimento of atendimentosMes) {
      if (
        atendimento.status === 'cancelado' ||
        atendimento.status === 'faltou'
      ) {
        continue;
      }
      sessoes += 1;
      const valor = Number(atendimento.valor ?? 0);
      if (atendimento.pago) {
        recebido += valor;
      } else if (new Date(atendimento.data_hora).getTime() <= agora) {
        aReceber += valor;
      }
    }
    return { recebido, aReceber, sessoes };
  }, [atendimentosMes]);

  const ehMesAtual = useMemo(() => {
    const agora = new Date();
    return (
      mesFinanceiro.ano === agora.getFullYear() &&
      mesFinanceiro.mes === agora.getMonth()
    );
  }, [mesFinanceiro]);

  function mudarMesFinanceiro(delta: number) {
    setMesFinanceiro((atual) => {
      const data = new Date(atual.ano, atual.mes + delta, 1);
      const agora = new Date();
      const limite = new Date(agora.getFullYear(), agora.getMonth(), 1);
      if (data > limite) return atual;
      return { ano: data.getFullYear(), mes: data.getMonth() };
    });
  }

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
    setEditFisioterapeutaId(paciente.fisioterapeuta_id ?? '');
    setEditFisioGravada(
      paciente.fisioterapeuta_id
        ? {
            id: paciente.fisioterapeuta_id,
            nome: paciente.fisioterapeuta_nome ?? null,
            whatsapp: paciente.fisioterapeuta_whatsapp ?? null,
          }
        : null,
    );
    setEditCpfCnpj(paciente.cpf_cnpj ?? '');
    setEditTipo(paciente.tipo_atendimento);
    setEditEnderecoPartes({
      cidade: paciente.cidade?.trim() || 'Itajubá',
      bairro: paciente.bairro ?? '',
      rua: paciente.rua ?? '',
      numero: paciente.numero ?? '',
      pontoReferencia: paciente.ponto_referencia ?? '',
    });
    setEditEnderecoAntigo(
      paciente.rua?.trim() || paciente.bairro?.trim()
        ? ''
        : (paciente.endereco ?? ''),
    );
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

    const cpfCnpjValidado = validarCpfCnpj(editCpfCnpj);
    if (cpfCnpjValidado === undefined) {
      setErro('CPF/CNPJ inválido. Confira os números ou deixe o campo vazio.');
      return;
    }

    if (editTipo === 'domiciliar') {
      const erroEndereco = validarEnderecoDomiciliar(editEnderecoPartes);
      if (erroEndereco) {
        setErro(erroEndereco);
        return;
      }
    }

    try {
      setSalvandoEdicao(true);
      setErro(null);
      setMensagemSucesso(null);

      await atualizarPaciente(pacienteEditandoId, {
        nome_completo: editNome.trim(),
        telefone: editTelefone.trim() || null,
        tipo_atendimento: editTipo,
        endereco:
          editTipo === 'domiciliar'
            ? montarEndereco(editEnderecoPartes)
            : null,
        cidade:
          editTipo === 'domiciliar'
            ? editEnderecoPartes.cidade.trim() || null
            : null,
        bairro:
          editTipo === 'domiciliar'
            ? editEnderecoPartes.bairro.trim() || null
            : null,
        rua:
          editTipo === 'domiciliar'
            ? editEnderecoPartes.rua.trim() || null
            : null,
        numero:
          editTipo === 'domiciliar'
            ? editEnderecoPartes.numero.trim() || null
            : null,
        ponto_referencia:
          editTipo === 'domiciliar'
            ? editEnderecoPartes.pontoReferencia.trim() || null
            : null,
        valor_sessao: valorNumerico,
        ativo: editAtivo,
        observacoes: editObservacoes.trim() || null,
        cpf_cnpj: cpfCnpjValidado,
        ...camposFisioResponsavel(editFisioterapeutaId, editFisioGravada),
      });

      setPacienteEditandoId(null);
      setMensagemSucesso('Dados e observações do paciente atualizados.');
      await carregarDados();
    } catch (err) {
      setErro(traduzirErro(err, 'Erro ao atualizar paciente.'));
    } finally {
      setSalvandoEdicao(false);
    }
  }

  async function executarCadastro() {
    const valorNumerico = Number(valorSessao.replace(',', '.'));
    if (
      !nomeCompleto.trim() ||
      Number.isNaN(valorNumerico) ||
      valorNumerico < 0
    ) {
      setErro('Informe o nome completo e um valor de sessão válido.');
      return;
    }

    const cpfCnpjValidado = validarCpfCnpj(cpfCnpj);
    if (cpfCnpjValidado === undefined) {
      setErro('CPF/CNPJ inválido. Confira os números ou deixe o campo vazio.');
      return;
    }

    const erroWhatsApp = validarWhatsApp(telefone);
    if (erroWhatsApp) {
      setErro(erroWhatsApp);
      return;
    }

    if (tipoAtendimento === 'domiciliar') {
      const erroEndereco = validarEnderecoDomiciliar(enderecoPartes);
      if (erroEndereco) {
        setErro(erroEndereco);
        return;
      }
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
          tipoAtendimento === 'domiciliar'
            ? montarEndereco(enderecoPartes)
            : null,
        cidade:
          tipoAtendimento === 'domiciliar'
            ? enderecoPartes.cidade.trim() || null
            : null,
        bairro:
          tipoAtendimento === 'domiciliar'
            ? enderecoPartes.bairro.trim() || null
            : null,
        rua:
          tipoAtendimento === 'domiciliar'
            ? enderecoPartes.rua.trim() || null
            : null,
        numero:
          tipoAtendimento === 'domiciliar'
            ? enderecoPartes.numero.trim() || null
            : null,
        ponto_referencia:
          tipoAtendimento === 'domiciliar'
            ? enderecoPartes.pontoReferencia.trim() || null
            : null,
        valor_sessao: valorNumerico,
        ativo: true,
        observacoes: observacoes.trim() || null,
        cpf_cnpj: cpfCnpjValidado,
        ...camposFisioResponsavel(fisioterapeutaId),
      });

      setNomeCompleto('');
      setTelefone('');
      setFisioterapeutaId(
        fisioterapeutas.length === 1 ? fisioterapeutas[0].id : '',
      );
      setCpfCnpj('');
      setEnderecoPartes(ENDERECO_VAZIO);
      rascunhoNovoPaciente.limpar();
      setValorSessao('');
      setObservacoes('');
      setAvisoDuplicado(null);
      setMostrarFormNovo(false);
      setMensagemSucesso('Paciente cadastrado com sucesso.');

      await carregarDados();
    } catch (err) {
      setErro(traduzirErro(err, 'Erro ao cadastrar paciente.'));
    } finally {
      setSalvando(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const nomeNormalizado = normalizarTexto(nomeCompleto);
    const existente = nomeNormalizado
      ? pacientesCadastro.find(
          (p) => normalizarTexto(p.nome_completo) === nomeNormalizado,
        )
      : undefined;

    if (existente) {
      setErro(null);
      setMensagemSucesso(null);
      setAvisoDuplicado(formatarNomeExibicao(existente.nome_completo));
      return;
    }

    await executarCadastro();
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
      setMostrarFormLancamento(false);
      await carregarDados();
      await carregarMes(mesFinanceiro.ano, mesFinanceiro.mes);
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
      await carregarMes(mesFinanceiro.ano, mesFinanceiro.mes);
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao lançar sessão a receber.',
      );
    } finally {
      setAcaoFinanceiraId(null);
    }
  }

  async function handleReceberSessao(paciente: ResumoFinanceiroPaciente) {
    try {
      setAcaoFinanceiraId(paciente.id);
      setErro(null);
      setMensagemSucesso(null);

      const resultado = await quitarProximaSessaoPendente(paciente);
      const nome = formatarNomeExibicao(paciente.nome_completo);
      const listaAtualizada = await carregarDados();
      await carregarMes(mesFinanceiro.ano, mesFinanceiro.mes);

      const saldoAgora = Number(
        listaAtualizada.find((item) => item.id === paciente.id)
          ?.valor_a_receber ?? 0,
      );
      if (resultado === 'quitada') {
        setMensagemSucesso(
          saldoAgora > 0
            ? `Recebido: 1 sessão de ${nome} foi marcada como paga. Saldo em aberto agora: ${formatarMoeda(saldoAgora)}.`
            : `Recebido: 1 sessão de ${nome} foi marcada como paga. ${nome} ficou em dia.`,
        );
      } else {
        setMensagemSucesso(
          `Não havia sessão em aberto de ${nome}; registrei 1 sessão paga adiantada.`,
        );
      }
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao receber sessão.',
      );
    } finally {
      setAcaoFinanceiraId(null);
    }
  }

  const mostrarCadastro = modo === 'cadastro' || modo === 'todos';
  const mostrarFinanceiro = modo === 'financeiro' || modo === 'todos';

  const chipsFiltro: Array<{ valor: FiltroPaciente; rotulo: string }> = [
    { valor: 'todos', rotulo: 'Todos' },
    { valor: 'ativos', rotulo: 'Ativos' },
    { valor: 'domiciliar', rotulo: 'Domiciliar' },
    { valor: 'saldo', rotulo: 'Com saldo a receber' },
  ];


  function renderCartaoDevedor(p: ResumoFinanceiroPaciente) {
    const ocupada = acaoFinanceiraId === p.id;
    const valorAberto = Number(p.valor_a_receber ?? 0);
    const qtdAberto = Number(p.sessoes_a_receber ?? 0);
    const maisAntiga = pendenciaMaisAntigaPorPaciente.get(p.id);
    const dias = maisAntiga ? diasDesde(maisAntiga.data_hora) : null;
    const linkZap = montarLinkWhatsAppCobranca(
      p.telefone ?? telefonePorPaciente.get(p.id),
      p.nome_completo,
      valorAberto,
    );
    return (
      <article key={p.id} className="fin2-card">
        <div className="fin2-card-top">
          <div className="fin2-avatar" aria-hidden="true">
            {iniciaisPaciente(p.nome_completo)}
          </div>
          <div className="fin2-body">
            <div className="fin2-name-row">
              <strong className="fin2-name">
                {formatarNomeExibicao(p.nome_completo)}
              </strong>
              <span className="fin2-debt">{formatarMoeda(valorAberto)}</span>
            </div>
            <span className="fin2-meta">
              {qtdAberto} sessão(ões) em aberto
              {dias !== null &&
                (dias === 0
                  ? ' · mais antiga de hoje'
                  : dias === 1
                    ? ' · mais antiga há 1 dia'
                    : ` · mais antiga há ${dias} dias`)}
            </span>
            <div className="fin2-actions">
              <button
                type="button"
                className="btn btn-primary fin2-btn"
                disabled={ocupada}
                onClick={() => void handleReceberSessao(p)}
              >
                {ocupada ? 'Recebendo...' : 'Receber 1 sessão'}
              </button>
              {linkZap && (
                <a
                  href={linkZap}
                  target="_blank"
                  rel="noreferrer"
                  className="btn fin2-btn"
                >
                  WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
      </article>
    );
  }

  function renderCartaoEmDia(p: ResumoFinanceiroPaciente) {
    const ocupada = acaoFinanceiraId === p.id;
    return (
      <article key={p.id} className="fin2-card">
        <div className="fin2-card-top">
          <div className="fin2-avatar" aria-hidden="true">
            {iniciaisPaciente(p.nome_completo)}
          </div>
          <div className="fin2-body">
            <div className="fin2-name-row">
              <strong className="fin2-name">
                {formatarNomeExibicao(p.nome_completo)}
              </strong>
              <span className="fin2-pill-ok">Em dia</span>
            </div>
            <span className="fin2-meta">
              {formatarTipoAtendimento(p.tipo_atendimento)} ·{' '}
              {descreverSessoesPaciente(p)}
            </span>
            <div className="fin2-actions">
              <button
                type="button"
                className="btn fin2-btn"
                disabled={ocupada}
                onClick={() => void handleSessaoAReceber(p)}
              >
                {ocupada ? 'Salvando...' : '+1 a receber'}
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  }

  function renderFormularioEdicao() {
    return (
      <form onSubmit={handleSalvarEdicao} className="pac2-edit-form">
        <h4>Editando: {editNome}</h4>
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
            <label htmlFor="edit-fisioterapeuta">
              Fisioterapeuta responsável
            </label>
            <select
              id="edit-fisioterapeuta"
              value={editFisioterapeutaId}
              onChange={(e) => setEditFisioterapeutaId(e.target.value)}
            >
              <option value="">Sem fisio</option>
              {editFisioGravada &&
                !fisioterapeutas.some((f) => f.id === editFisioGravada.id) && (
                  <option value={editFisioGravada.id}>
                    {editFisioGravada.nome
                      ? formatarNomeExibicao(editFisioGravada.nome)
                      : 'Fisio vinculada'}
                  </option>
                )}
              {fisioterapeutas.map((fisio) => (
                <option key={fisio.id} value={fisio.id}>
                  {formatarNomeExibicao(fisio.nome)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="edit-cpf-cnpj">CPF/CNPJ (para nota fiscal)</label>
            <input
              id="edit-cpf-cnpj"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={editCpfCnpj}
              onChange={(e) => setEditCpfCnpj(formatarCpfCnpj(e.target.value))}
              placeholder="Opcional"
            />
          </div>
          <div className="field">
            <label htmlFor="edit-tipo">Tipo de atendimento</label>
            <select
              id="edit-tipo"
              value={editTipo}
              onChange={(e) => setEditTipo(e.target.value as TipoAtendimento)}
            >
              <option value="clinica">Clínica</option>
              <option value="domiciliar">Domiciliar</option>
            </select>
          </div>
          {editTipo === 'domiciliar' && (
            <>
              {editEnderecoAntigo && (
                <div className="field field-full">
                  <p className="endereco-antigo">
                    Endereço gravado antes: <strong>{editEnderecoAntigo}</strong>
                    <br />
                    Passe para os campos abaixo para ficar separado.
                  </p>
                </div>
              )}
              <CamposEndereco
                prefixoId="edit"
                valor={editEnderecoPartes}
                onChange={setEditEnderecoPartes}
              />
            </>
          )}
          <div className="field">
            <label htmlFor="edit-valor">Valor da sessão (R$)</label>
            <input
              id="edit-valor"
              type="text"
              inputMode="decimal"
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
    );
  }

  return (
    <section className={mostrarCadastro ? 'pac2' : 'fin2'}>
      {mostrarCadastro ? (
        <div className="pac2-head">
          <div>
            <h2>Pacientes</h2>
            {!carregando && !mostrarFormNovo && pacientesCadastro.length > 0 && (
              <p className="pac2-resumo-linha">
                {resumoCadastro.total} paciente(s) · {resumoCadastro.ativos}{' '}
                ativo(s) · {resumoCadastro.domiciliares} domiciliar(es)
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-primary pac2-btn-novo"
            onClick={() => {
              setMostrarFormNovo((atual) => !atual);
              setAvisoDuplicado(null);
            }}
          >
            {mostrarFormNovo ? 'Fechar' : '+ Novo'}
          </button>
        </div>
      ) : null}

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

      {mostrarCadastro && mostrarFormNovo && (
        <form onSubmit={handleSubmit} className="card">
          <h3>Novo Paciente</h3>
          {rascunhoNovoPaciente.restaurado && (
            <div className="rascunho-aviso" role="status">
              <span>Rascunho restaurado — continue de onde parou.</span>
              <button
                type="button"
                className="btn rascunho-limpar"
                onClick={limparRascunhoNovoPaciente}
              >
                Limpar rascunho
              </button>
            </div>
          )}
          <div className="form-grid">
            <div className="field">
              <label htmlFor="nome-paciente">Nome completo</label>
              <input
                id="nome-paciente"
                type="text"
                value={nomeCompleto}
                onChange={(e) => {
                  setNomeCompleto(e.target.value);
                  setAvisoDuplicado(null);
                }}
                placeholder="Ex.: Maria Clara Silva"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="telefone-paciente">WhatsApp</label>
              <input
                id="telefone-paciente"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={telefone}
                onChange={(e) => setTelefone(formatarWhatsApp(e.target.value))}
                placeholder="Ex.: (35) 9 9999-9999"
              />
              <small style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                DDD e número completo, com o 9 na frente.
              </small>
            </div>
            <div className="field">
              <label htmlFor="fisioterapeuta-paciente">
                Fisioterapeuta responsável
              </label>
              <select
                id="fisioterapeuta-paciente"
                value={fisioterapeutaId}
                onChange={(e) => setFisioterapeutaId(e.target.value)}
              >
                <option value="">Sem fisio</option>
                {fisioterapeutas.map((fisio) => (
                  <option key={fisio.id} value={fisio.id}>
                    {formatarNomeExibicao(fisio.nome)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cpf-cnpj-paciente">
                CPF/CNPJ (para nota fiscal)
              </label>
              <input
                id="cpf-cnpj-paciente"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={cpfCnpj}
                onChange={(e) => setCpfCnpj(formatarCpfCnpj(e.target.value))}
                placeholder="Opcional"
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
              <CamposEndereco
                prefixoId="novo"
                valor={enderecoPartes}
                onChange={setEnderecoPartes}
              />
            )}
            <div className="field">
              <label htmlFor="valor-sessao">Valor da sessão (R$)</label>
              <input
                id="valor-sessao"
                type="text"
                inputMode="decimal"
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

          {avisoDuplicado && (
            <div className="pac2-duplicado" role="alert">
              <p>
                Já existe um paciente chamado{' '}
                <strong>{avisoDuplicado}</strong>. Se for a mesma pessoa, use
                o cadastro que já existe. Se for outra pessoa, toque em
                Cadastrar mesmo assim.
              </p>
              <div className="actions-group">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={salvando}
                  onClick={() => void executarCadastro()}
                >
                  {salvando ? 'Salvando...' : 'Cadastrar mesmo assim'}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={salvando}
                  onClick={() => setAvisoDuplicado(null)}
                >
                  Voltar
                </button>
              </div>
            </div>
          )}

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
      )}

      {mostrarCadastro && !mostrarFormNovo && (
        <>
          {(carregando ||
            pacientesCadastro.length > 0 ||
            buscaPaciente.trim()) && (
            <>
          <div className="pac2-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={buscaPaciente}
              onChange={(e) => setBuscaPaciente(e.target.value)}
              placeholder="Buscar por nome ou telefone…"
              aria-label="Buscar paciente"
            />
          </div>

          <div className="pac2-chips" role="group" aria-label="Filtrar pacientes">
            {chipsFiltro.map((chip) => (
              <button
                key={chip.valor}
                type="button"
                className={`pac2-chip ${filtroPaciente === chip.valor ? 'on' : ''}`}
                aria-pressed={filtroPaciente === chip.valor}
                onClick={() => setFiltroPaciente(chip.valor)}
              >
                {chip.rotulo}
              </button>
            ))}
          </div>
            </>
          )}

          {carregando ? (
            <p>Carregando pacientes...</p>
          ) : pacientesCadastro.length === 0 ? (
            <p className="pac2-resumo-linha">
              Nenhum paciente cadastrado ainda. Toque em + Novo para
              cadastrar.
            </p>
          ) : pacientesFiltrados.length === 0 ? (
            <div className="pac2-empty">
              <p>
                Nenhum paciente encontrado
                {buscaPaciente ? ` para “${buscaPaciente}”` : ''} neste
                filtro.
              </p>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setBuscaPaciente('');
                  setFiltroPaciente('todos');
                }}
              >
                Limpar busca e filtros
              </button>
            </div>
          ) : (
            <div className="pac2-list">
              {pacientesFiltrados.map((p) => {
                const linkZap = montarLinkWhatsApp(p.telefone, p.nome_completo);
                const saldo = Number(
                  resumoPorId.get(p.id)?.valor_a_receber ?? 0,
                );
                const editando = pacienteEditandoId === p.id;
                return (
                  <article
                    key={p.id}
                    className={`pac2-card ${p.ativo ? '' : 'inativo'}`}
                  >
                    <div className="pac2-card-top">
                      <div className="pac2-avatar" aria-hidden="true">
                        {iniciaisPaciente(p.nome_completo)}
                      </div>
                      <div className="pac2-body">
                        <div className="pac2-name-row">
                          <strong className="pac2-name">
                            {formatarNomeExibicao(p.nome_completo)}
                          </strong>
                          {!p.ativo ? (
                            <span className="pac2-pill pac2-pill-off">
                              Inativo
                            </span>
                          ) : saldo > 0 ? (
                            <span className="pac2-pill pac2-pill-debt">
                              {formatarMoeda(saldo)} a receber
                            </span>
                          ) : (
                            <span className="pac2-pill pac2-pill-ok">
                              Em dia
                            </span>
                          )}
                        </div>
                        <span className="pac2-meta">
                          {formatarTipoAtendimento(p.tipo_atendimento)} ·{' '}
                          {p.telefone || 'sem telefone'} · sessão{' '}
                          {formatarMoeda(p.valor_sessao)}
                        </span>
                        <span className="pac2-meta">
                          {p.fisioterapeuta_nome
                            ? `Fisio: ${formatarNomeExibicao(p.fisioterapeuta_nome)}`
                            : p.fisioterapeuta_id
                              ? 'Fisio: vinculada'
                              : 'Sem fisio responsável'}
                        </span>
                        {p.tipo_atendimento === 'domiciliar' &&
                          enderecoParaExibir(p) && (
                            <span className="pac2-meta pac2-endereco">
                              {enderecoParaExibir(p)}{' '}
                              <a
                                href={linkMapa(enderecoParaExibir(p) ?? '')}
                                target="_blank"
                                rel="noreferrer"
                                className="endereco-mapa-link"
                              >
                                Abrir no mapa
                              </a>
                            </span>
                          )}
                        {p.observacoes && !editando && (
                          <p className="pac2-obs">{p.observacoes}</p>
                        )}
                        <div className="pac2-actions">
                          {linkZap && (
                            <a
                              href={linkZap}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-primary pac2-btn"
                            >
                              WhatsApp
                            </a>
                          )}
                          <button
                            type="button"
                            className="btn pac2-btn"
                            onClick={() =>
                              editando ? cancelarEdicao() : iniciarEdicao(p)
                            }
                          >
                            {editando ? 'Fechar edição' : 'Editar'}
                          </button>
                        </div>
                      </div>
                    </div>
                    {editando && renderFormularioEdicao()}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {mostrarFinanceiro && (
        <div className="fin2-bloco">
          <div className="fin2-head">
            <div>
              <h2>Financeiro</h2>
              {!carregando && (
                <p className="fin2-resumo-linha">
                  {devedores.length === 0
                    ? 'Ninguém devendo no momento'
                    : `${devedores.length} paciente(s) com saldo em aberto`}
                </p>
              )}
            </div>
            <button
              type="button"
              className="btn fin2-btn-lancar"
              onClick={() => setMostrarFormLancamento((atual) => !atual)}
              disabled={pacientesResumo.length === 0}
            >
              {mostrarFormLancamento ? 'Fechar' : '+ Lançar sessões'}
            </button>
          </div>

          {mostrarFormLancamento && pacientesResumo.length > 0 && (
            <form onSubmit={handleLancamentoFormulario} className="card">
              <h3>Lançamento rápido de sessões</h3>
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
                      setTipoLancamento(e.target.value as TipoLancamentoSessao)
                    }
                  >
                    <option value="a_receber">A receber (pendente)</option>
                    <option value="paga">Sessão paga</option>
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
                  <div className="fin2-valor-estimado">
                    {pacienteSelecionadoLancamento
                      ? formatarMoeda(
                          pacienteSelecionadoLancamento.valor_sessao *
                            quantidadeLancamento,
                        )
                      : formatarMoeda(0)}
                  </div>
                </div>
              </div>

              <div className="form-submit-row">
                <button
                  type="submit"
                  className={`btn ${
                    tipoLancamento === 'paga' ? 'btn-success' : 'btn-primary'
                  } fin2-btn`}
                  disabled={salvandoLancamento || !pacienteSelecionadoLancamento}
                >
                  {salvandoLancamento
                    ? 'Registrando...'
                    : tipoLancamento === 'paga'
                      ? `Registrar ${quantidadeLancamento} sessão(ões) paga(s)`
                      : `Registrar ${quantidadeLancamento} sessão(ões) a receber`}
                </button>
              </div>
            </form>
          )}

          <div className="fin2-mesnav">
            <button
              type="button"
              className="fin2-arrow"
              aria-label="Mês anterior"
              onClick={() => mudarMesFinanceiro(-1)}
            >
              ‹
            </button>
            <strong className="fin2-mesnome">
              {formatarMesAno(mesFinanceiro.ano, mesFinanceiro.mes)}
            </strong>
            <button
              type="button"
              className="fin2-arrow"
              aria-label="Próximo mês"
              onClick={() => mudarMesFinanceiro(1)}
              disabled={ehMesAtual}
            >
              ›
            </button>
          </div>

          <div className="fin2-strip" aria-busy={carregandoMes}>
            <div>
              <b>{carregandoMes ? '…' : formatarMoeda(totaisMes.recebido)}</b>
              <span>recebido no mês</span>
            </div>
            <div className="fin2-strip-mid">
              <b>{carregandoMes ? '…' : formatarMoeda(totaisMes.aReceber)}</b>
              <span>a receber</span>
            </div>
            <div>
              <b>{carregandoMes ? '…' : totaisMes.sessoes}</b>
              <span>sessões no mês</span>
            </div>
          </div>
          <p className="fin2-nota">
            Valores do mês contados pela data da sessão, sem cancelamentos e
            faltas.
          </p>
          {erroMes && (
            <div className="alert-error" role="alert">
              {erroMes}
            </div>
          )}

          <div className="fin2-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={buscaFinanceiro}
              onChange={(e) => setBuscaFinanceiro(e.target.value)}
              placeholder="Buscar paciente (ver todos)…"
              aria-label="Buscar paciente no financeiro"
            />
            {buscaFinanceiro && (
              <button
                type="button"
                className="fin2-search-clear"
                onClick={() => setBuscaFinanceiro('')}
              >
                Limpar
              </button>
            )}
          </div>

          {carregando ? (
            <div className="fin2-empty">
              <p>Carregando financeiro...</p>
            </div>
          ) : pacientesResumo.length === 0 ? (
            <div className="fin2-empty">
              <p>Nenhum paciente cadastrado ainda.</p>
            </div>
          ) : termoBuscaFinanceiro ? (
            <>
              <h3 className="fin2-sec">Resultado da busca</h3>
              {resultadosBuscaFinanceiro.length === 0 ? (
                <div className="fin2-empty">
                  <p>
                    Nenhum paciente encontrado para “{buscaFinanceiro}”.
                  </p>
                </div>
              ) : (
                <div className="fin2-list">
                  {resultadosBuscaFinanceiro.map((p) =>
                    Number(p.valor_a_receber ?? 0) > 0
                      ? renderCartaoDevedor(p)
                      : renderCartaoEmDia(p),
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <h3 className="fin2-sec">Quem deve</h3>
              {devedores.length === 0 ? (
                <div className="fin2-empty">
                  <p>Ninguém devendo. Tudo em dia por aqui.</p>
                </div>
              ) : (
                <div className="fin2-list">
                  {devedores.map((p) => renderCartaoDevedor(p))}
                </div>
              )}
              <p className="fin2-nota">
                Quem está em dia não aparece aqui. Busque pelo nome para ver
                todos e lançar uma sessão avulsa.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
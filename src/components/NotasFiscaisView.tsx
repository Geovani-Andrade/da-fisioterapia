import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  criarRascunhoNotaFiscal,
  listarAtendimentosMes,
  listarNotasFiscais,
  listarPacientes,
  type AtendimentoAgenda,
} from '../services/clinicaService';
import type { NotaFiscal, Paciente } from '../types/clinica';

const CONECTORES_NOME = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

function formatarNomeProprio(nome: string): string {
  const limpo = nome.trim().replace(/\s+/g, ' ');
  if (!limpo) return '';

  return limpo
    .toLowerCase()
    .split(' ')
    .map((palavra, indice) => {
      if (indice > 0 && CONECTORES_NOME.has(palavra)) {
        return palavra;
      }
      return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    })
    .join(' ');
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatarData(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return iso;
  return data.toLocaleDateString('pt-BR');
}

function escaparHtml(texto: string): string {
  return texto
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function abrirDocumentoPreviaNfse(nf: NotaFiscal): boolean {
  const janela = window.open('', '_blank', 'width=840,height=920');
  if (!janela) return false;

  const numeroPrevia = nf.id ? nf.id.slice(0, 8).toUpperCase() : '00000001';
  const dataEmissao = formatarData(nf.created_at);
  const valorFormatado = formatarMoeda(nf.valor);
  const nomeTomador = escaparHtml(formatarNomeProprio(nf.paciente_nome));
  const docTomador = escaparHtml(nf.cpf_cnpj_tomador || 'Não informado');
  const descricao = escaparHtml(nf.descricao_servico);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Prévia NFS-e #${numeroPrevia} - ${nomeTomador}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
    }
    .toolbar {
      max-width: 780px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .btn-print {
      background: #0284c7;
      color: #fff;
      border: none;
      padding: 10px 18px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-close {
      background: #fff;
      color: #334155;
      border: 1px solid #cbd5e1;
      padding: 10px 16px;
      border-radius: 8px;
      font-size: 14px;
      cursor: pointer;
    }
    .sheet {
      max-width: 780px;
      margin: 0 auto;
      background: #fff;
      border: 1px solid #94a3b8;
      border-radius: 4px;
      overflow: hidden;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
    }
    .watermark {
      background: #fef3c7;
      color: #92400e;
      text-align: center;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.06em;
      padding: 8px 12px;
      border-bottom: 1px solid #f59e0b;
      text-transform: uppercase;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: stretch;
      border-bottom: 1px solid #94a3b8;
    }
    .header-left {
      padding: 18px 20px;
      flex: 1.618;
      border-right: 1px solid #94a3b8;
    }
    .header-left h1 {
      margin: 0 0 4px;
      font-size: 18px;
    }
    .header-left p {
      margin: 0;
      font-size: 12px;
      color: #475569;
    }
    .header-right {
      padding: 14px 18px;
      flex: 1;
      text-align: right;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 4px;
      font-size: 12px;
    }
    .header-right strong {
      font-size: 15px;
      color: #0f172a;
    }
    .section {
      border-bottom: 1px solid #94a3b8;
      padding: 14px 20px;
    }
    .section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #475569;
      margin: 0 0 10px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1.618fr 1fr;
      gap: 12px;
      font-size: 13px;
    }
    .field-label {
      display: block;
      font-size: 11px;
      color: #64748b;
      margin-bottom: 2px;
    }
    .desc-box {
      font-size: 13px;
      line-height: 1.5;
      min-height: 90px;
      white-space: pre-wrap;
    }
    .total-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 16px 20px;
      background: #f8fafc;
      font-size: 15px;
      font-weight: 700;
    }
    .footer {
      padding: 12px 20px;
      font-size: 11px;
      color: #64748b;
      text-align: center;
      border-top: 1px solid #cbd5e1;
    }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 1px solid #000; box-shadow: none; max-width: 100%; }
    }
    @media (max-width: 600px) {
      body { padding: 12px; }
      .header { flex-direction: column; }
      .header-left { border-right: none; border-bottom: 1px solid #94a3b8; }
      .header-right { text-align: left; }
      .grid-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button type="button" class="btn-print" onclick="window.print()">Imprimir / Salvar PDF</button>
    <button type="button" class="btn-close" onclick="window.close()">Fechar</button>
  </div>

  <main class="sheet">
    <div class="watermark">Prévia de NFS-e • Documento sem valor fiscal</div>

    <header class="header">
      <div class="header-left">
        <h1>DA Fisioterapia</h1>
        <p>Prestador de Serviços de Fisioterapia</p>
      </div>
      <div class="header-right">
        <span>Nº da Prévia</span>
        <strong>#${numeroPrevia}</strong>
        <span>Data: ${dataEmissao}</span>
      </div>
    </header>

    <section class="section">
      <h2 class="section-title">Tomador de Serviços</h2>
      <div class="grid-2">
        <div>
          <span class="field-label">Nome / Razão Social</span>
          <strong>${nomeTomador}</strong>
        </div>
        <div>
          <span class="field-label">CPF / CNPJ</span>
          <strong>${docTomador}</strong>
        </div>
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">Discriminação dos Serviços</h2>
      <div class="desc-box">${descricao}</div>
    </section>

    <div class="total-bar">
      <span>VALOR TOTAL DO SERVIÇO</span>
      <span>${valorFormatado}</span>
    </div>

    <footer class="footer">
      Este documento é apenas uma visualização prévia gerada para conferência antes da emissão oficial da NFS-e.
    </footer>
  </main>
</body>
</html>`;

  janela.document.open();
  janela.document.write(html);
  janela.document.close();
  return true;
}

const DESCRICAO_PADRAO =
  'Atendimento de Fisioterapia (sessão individual de 50 minutos)';

function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function iniciaisDoNome(nome: string): string {
  const partes = formatarNomeProprio(nome).split(' ').filter(Boolean);
  if (partes.length === 0) return '?';
  const primeira = partes[0].charAt(0);
  const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
  return (primeira + ultima).toUpperCase();
}

function nomeDoMes(ano: number, mesIndexZero: number): string {
  return new Date(ano, mesIndexZero, 1).toLocaleDateString('pt-BR', {
    month: 'long',
  });
}

interface ItemFila {
  pacienteId: string;
  nome: string;
  sessoesPagas: number;
  valorPago: number;
  valorPrevias: number;
  diferenca: number;
}

export function NotasFiscaisView() {
  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [formAberto, setFormAberto] = useState(false);
  const [pacienteNfId, setPacienteNfId] = useState('');
  const [cpfCnpjTomador, setCpfCnpjTomador] = useState('');
  const [valorNfTexto, setValorNfTexto] = useState('');
  const [descricaoNf, setDescricaoNf] = useState(DESCRICAO_PADRAO);
  const [notasGeradas, setNotasGeradas] = useState<NotaFiscal[]>([]);
  const [buscaPrevia, setBuscaPrevia] = useState('');

  const hoje = new Date();
  const [mesRef, setMesRef] = useState({
    ano: hoje.getFullYear(),
    mes: hoje.getMonth(),
  });
  const [atendimentosMes, setAtendimentosMes] = useState<AtendimentoAgenda[]>(
    [],
  );
  const [carregandoMes, setCarregandoMes] = useState(true);
  const [erroMes, setErroMes] = useState<string | null>(null);

  const formRef = useRef<HTMLDivElement | null>(null);

  const ehMesAtual =
    mesRef.ano === hoje.getFullYear() && mesRef.mes === hoje.getMonth();

  useEffect(() => {
    async function carregar() {
      try {
        setCarregando(true);
        const [listaPacientes, listaNotas] = await Promise.all([
          listarPacientes(),
          listarNotasFiscais(),
        ]);

        const ativos = listaPacientes.filter((p) => p.ativo);
        setPacientes(ativos);
        setNotasGeradas(listaNotas);

        if (ativos.length > 0) {
          setPacienteNfId(ativos[0].id);
          setValorNfTexto(String(ativos[0].valor_sessao));
          setCpfCnpjTomador(
            ativos[0].cpf_cnpj || cpfDaUltimaPrevia(listaNotas, ativos[0].id),
          );
        }
      } catch (err) {
        setErro(
          err instanceof Error
            ? err.message
            : 'Erro ao carregar dados de notas fiscais.',
        );
      } finally {
        setCarregando(false);
      }
    }

    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelado = false;
    async function carregarMes() {
      try {
        setCarregandoMes(true);
        setErroMes(null);
        const lista = await listarAtendimentosMes(mesRef.ano, mesRef.mes);
        if (!cancelado) setAtendimentosMes(lista);
      } catch (err) {
        if (!cancelado) {
          setAtendimentosMes([]);
          setErroMes(
            err instanceof Error
              ? err.message
              : 'Erro ao carregar as sessões do mês.',
          );
        }
      } finally {
        if (!cancelado) setCarregandoMes(false);
      }
    }
    void carregarMes();
    return () => {
      cancelado = true;
    };
  }, [mesRef]);

  function cpfDaUltimaPrevia(notas: NotaFiscal[], pacienteId: string): string {
    const doPaciente = notas
      .filter(
        (nf) =>
          nf.paciente_id === pacienteId &&
          nf.cpf_cnpj_tomador &&
          nf.cpf_cnpj_tomador !== 'Não informado',
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return doPaciente[0]?.cpf_cnpj_tomador ?? '';
  }

  // CPF/CNPJ: primeiro o do cadastro do paciente; se vazio, o da última prévia.
  function cpfDoPaciente(pacienteId: string): string {
    const doCadastro = pacientes.find((p) => p.id === pacienteId)?.cpf_cnpj;
    return doCadastro || cpfDaUltimaPrevia(notasGeradas, pacienteId);
  }

  const previasDoMes = useMemo(
    () =>
      notasGeradas.filter((nf) => {
        const data = new Date(nf.created_at);
        return (
          data.getFullYear() === mesRef.ano && data.getMonth() === mesRef.mes
        );
      }),
    [notasGeradas, mesRef],
  );

  const totaisMes = useMemo(() => {
    const pagas = atendimentosMes.filter(
      (a) => a.pago && a.status !== 'cancelado' && a.status !== 'faltou',
    );
    const valorPago = pagas.reduce((soma, a) => soma + Number(a.valor || 0), 0);
    const valorPrevias = previasDoMes.reduce(
      (soma, nf) => soma + Number(nf.valor || 0),
      0,
    );
    return {
      valorPago,
      valorPrevias,
      aPreparar: Math.max(0, valorPago - valorPrevias),
    };
  }, [atendimentosMes, previasDoMes]);

  const fila = useMemo<ItemFila[]>(() => {
    const porPaciente = new Map<string, ItemFila>();

    for (const a of atendimentosMes) {
      if (!a.pago || a.status === 'cancelado' || a.status === 'faltou') {
        continue;
      }
      const atual = porPaciente.get(a.paciente_id) ?? {
        pacienteId: a.paciente_id,
        nome: a.paciente_nome,
        sessoesPagas: 0,
        valorPago: 0,
        valorPrevias: 0,
        diferenca: 0,
      };
      atual.sessoesPagas += 1;
      atual.valorPago += Number(a.valor || 0);
      porPaciente.set(a.paciente_id, atual);
    }

    for (const nf of previasDoMes) {
      if (!nf.paciente_id) continue;
      const atual = porPaciente.get(nf.paciente_id);
      if (atual) atual.valorPrevias += Number(nf.valor || 0);
    }

    return [...porPaciente.values()]
      .map((item) => ({
        ...item,
        diferenca: item.valorPago - item.valorPrevias,
      }))
      .filter((item) => item.diferenca > 0.009)
      .sort((a, b) => b.diferenca - a.diferenca);
  }, [atendimentosMes, previasDoMes]);

  const previasFiltradas = useMemo(() => {
    const termo = normalizarTexto(buscaPrevia);
    const ordenadas = [...notasGeradas].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    if (!termo) {
      // Sem busca: só as prévias do mês selecionado.
      return ordenadas.filter((nf) => {
        const data = new Date(nf.created_at);
        return (
          data.getFullYear() === mesRef.ano && data.getMonth() === mesRef.mes
        );
      });
    }
    // Com busca: procura em todas, qualquer mês.
    return ordenadas.filter((nf) =>
      normalizarTexto(nf.paciente_nome).includes(termo),
    );
  }, [notasGeradas, buscaPrevia, mesRef]);

  function mudarMes(delta: number) {
    setMesRef((atual) => {
      const data = new Date(atual.ano, atual.mes + delta, 1);
      const agora = new Date();
      if (
        data.getFullYear() > agora.getFullYear() ||
        (data.getFullYear() === agora.getFullYear() &&
          data.getMonth() > agora.getMonth())
      ) {
        return atual;
      }
      return { ano: data.getFullYear(), mes: data.getMonth() };
    });
  }

  function abrirFormulario() {
    setFormAberto(true);
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function handlePrepararPrevia(item: ItemFila) {
    setPacienteNfId(item.pacienteId);
    setValorNfTexto(item.diferenca.toFixed(2).replace('.', ','));
    setDescricaoNf(
      `Atendimentos de fisioterapia — ${item.sessoesPagas} ${
        item.sessoesPagas === 1 ? 'sessão' : 'sessões'
      } em ${nomeDoMes(mesRef.ano, mesRef.mes)} de ${mesRef.ano}`,
    );
    setCpfCnpjTomador(cpfDoPaciente(item.pacienteId));
    setErro(null);
    setAviso(null);
    abrirFormulario();
  }

  function handleTrocarPacienteNf(novoId: string) {
    setPacienteNfId(novoId);
    const encontrado = pacientes.find((p) => p.id === novoId);
    if (encontrado) {
      setValorNfTexto(String(encontrado.valor_sessao));
    }
    setCpfCnpjTomador(cpfDoPaciente(novoId));
  }

  async function handleGerarRascunhoNf(e: FormEvent) {
    e.preventDefault();
    const paciente = pacientes.find((p) => p.id === pacienteNfId);
    const valorNum = Number(valorNfTexto.replace(',', '.'));

    if (!paciente || Number.isNaN(valorNum) || valorNum <= 0) {
      setErro('Selecione o paciente e informe um valor válido para a nota.');
      return;
    }

    try {
      setSalvando(true);
      setErro(null);
      setAviso(null);

      const nomeFormatado = formatarNomeProprio(paciente.nome_completo);
      const novaNota = await criarRascunhoNotaFiscal({
        paciente_id: paciente.id,
        paciente_nome: nomeFormatado,
        cpf_cnpj_tomador: cpfCnpjTomador.trim() || 'Não informado',
        descricao_servico: descricaoNf.trim(),
        valor: valorNum,
      });

      setNotasGeradas((atual) => [novaNota, ...atual]);
      setFormAberto(false);
      const abriu = abrirDocumentoPreviaNfse(novaNota);
      setAviso(
        abriu
          ? `Prévia gerada e aberta para ${formatarNomeProprio(novaNota.paciente_nome)}.`
          : `Prévia salva para ${formatarNomeProprio(novaNota.paciente_nome)}. Toque em "Abrir" na lista abaixo.`,
      );
    } catch (err) {
      setErro(
        err instanceof Error
          ? err.message
          : 'Erro ao salvar rascunho de NFS-e.',
      );
    } finally {
      setSalvando(false);
    }
  }

  function handleAbrirRascunho(nf: NotaFiscal) {
    setErro(null);
    const abriu = abrirDocumentoPreviaNfse(nf);
    if (!abriu) {
      setErro(
        'O navegador bloqueou a nova aba. Permita pop-ups para visualizar a prévia em PDF.',
      );
      return;
    }
    setAviso(
      `Documento de prévia aberto para ${formatarNomeProprio(nf.paciente_nome)}.`,
    );
  }

  return (
    <section className="nf2">
      <div className="nf2-head">
        <div>
          <h2>Notas Fiscais</h2>
          <p className="nf2-resumo-linha">
            Prévias de NFS-e para conferência antes da emissão oficial.
          </p>
        </div>
        <button
          type="button"
          className="btn nf2-btn-nova"
          onClick={() => (formAberto ? setFormAberto(false) : abrirFormulario())}
        >
          {formAberto ? 'Fechar' : '+ Nova prévia'}
        </button>
      </div>

      {aviso && (
        <div className="alert-success" role="status">
          {aviso}
        </div>
      )}
      {erro && (
        <div className="alert-error" role="alert">
          {erro}
        </div>
      )}

      {formAberto && (
        <div className="card nf2-form-card" ref={formRef}>
          <h3>Preparar Prévia de NFS-e</h3>
          {carregando ? (
            <p>Carregando dados...</p>
          ) : (
            <form onSubmit={handleGerarRascunhoNf} className="form-grid">
              <div className="field">
                <label htmlFor="nf-paciente">Paciente / Tomador</label>
                <select
                  id="nf-paciente"
                  value={pacienteNfId}
                  onChange={(e) => handleTrocarPacienteNf(e.target.value)}
                >
                  {pacientes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatarNomeProprio(p.nome_completo)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="nf-doc">CPF ou CNPJ do Tomador</label>
                <input
                  id="nf-doc"
                  type="text"
                  value={cpfCnpjTomador}
                  onChange={(e) => setCpfCnpjTomador(e.target.value)}
                  placeholder="000.000.000-00"
                />
              </div>

              <div className="field">
                <label htmlFor="nf-valor">Valor do Serviço (R$)</label>
                <input
                  id="nf-valor"
                  type="text"
                  inputMode="decimal"
                  value={valorNfTexto}
                  onChange={(e) => setValorNfTexto(e.target.value)}
                  required
                />
              </div>

              <div className="field field-full">
                <label htmlFor="nf-descricao">Discriminação do Serviço</label>
                <input
                  id="nf-descricao"
                  type="text"
                  value={descricaoNf}
                  onChange={(e) => setDescricaoNf(e.target.value)}
                  required
                />
              </div>

              <div className="field field-full nf2-form-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={salvando}
                >
                  {salvando ? 'Gerando prévia...' : 'Gerar Prévia de NFS-e'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setFormAberto(false)}
                  disabled={salvando}
                >
                  Cancelar
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <div className="nf2-mesnav">
        <button
          type="button"
          className="nf2-arrow"
          aria-label="Mês anterior"
          onClick={() => mudarMes(-1)}
        >
          ‹
        </button>
        <strong className="nf2-mesnome">
          {nomeDoMes(mesRef.ano, mesRef.mes)} de {mesRef.ano}
        </strong>
        <button
          type="button"
          className="nf2-arrow"
          aria-label="Próximo mês"
          onClick={() => mudarMes(1)}
          disabled={ehMesAtual}
        >
          ›
        </button>
      </div>

      <div className="nf2-strip">
        <div>
          <b>{carregandoMes ? '…' : formatarMoeda(totaisMes.valorPago)}</b>
          <span>sessões pagas no mês</span>
        </div>
        <div className="nf2-strip-mid">
          <b>{formatarMoeda(totaisMes.valorPrevias)}</b>
          <span>em prévias geradas</span>
        </div>
        <div>
          <b>{carregandoMes ? '…' : formatarMoeda(totaisMes.aPreparar)}</b>
          <span>a preparar</span>
        </div>
      </div>
      <p className="nf2-nota">
        Estimativa pela data da sessão e das prévias geradas no mês — a prévia
        ainda não fica ligada a cada sessão.
      </p>

      {erroMes && (
        <div className="alert-error" role="alert">
          {erroMes}
        </div>
      )}

      <h3 className="nf2-sec">Fila para preparar</h3>
      {carregando || carregandoMes ? (
        <div className="nf2-empty">
          <p>Carregando a fila do mês...</p>
        </div>
      ) : fila.length === 0 ? (
        <div className="nf2-empty">
          <p>Nada a preparar neste mês.</p>
        </div>
      ) : (
        <div className="nf2-list">
          {fila.map((item) => (
            <article key={item.pacienteId} className="nf2-card">
              <div className="nf2-avatar" aria-hidden="true">
                {iniciaisDoNome(item.nome)}
              </div>
              <div className="nf2-body">
                <div className="nf2-name">
                  {formatarNomeProprio(item.nome)} ·{' '}
                  <span className="nf2-valor">
                    {formatarMoeda(item.diferenca)}
                  </span>
                </div>
                <div className="nf2-meta">
                  {item.sessoesPagas}{' '}
                  {item.sessoesPagas === 1
                    ? 'sessão paga no mês'
                    : 'sessões pagas no mês'}{' '}
                  ·{' '}
                  {item.valorPrevias > 0
                    ? `prévia de ${formatarMoeda(item.valorPrevias)} já gerada`
                    : 'nenhuma prévia ainda'}
                </div>
                <div className="nf2-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handlePrepararPrevia(item)}
                  >
                    Preparar prévia
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <h3 className="nf2-sec nf2-sec-previas">
        Prévias salvas
        {!buscaPrevia.trim() &&
          ` em ${nomeDoMes(mesRef.ano, mesRef.mes)} (${previasFiltradas.length})`}
      </h3>
      <div className="nf2-search">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          value={buscaPrevia}
          onChange={(e) => setBuscaPrevia(e.target.value)}
          placeholder="Buscar prévia por nome (todos os meses)..."
          aria-label="Buscar prévia por nome"
        />
        {buscaPrevia && (
          <button
            type="button"
            className="nf2-search-clear"
            onClick={() => setBuscaPrevia('')}
          >
            Limpar
          </button>
        )}
      </div>

      {carregando ? (
        <div className="nf2-empty">
          <p>Carregando prévias...</p>
        </div>
      ) : previasFiltradas.length === 0 ? (
        <div className="nf2-empty">
          <p>
            {buscaPrevia.trim()
              ? `Nenhuma prévia encontrada para “${buscaPrevia.trim()}”.`
              : notasGeradas.length === 0
                ? 'Nenhuma prévia gerada ainda.'
                : 'Nenhuma prévia gerada neste mês. Use a busca para ver as de outros meses.'}
          </p>
        </div>
      ) : (
        <div className="nf2-list">
          {previasFiltradas.map((nf) => {
            const data = new Date(nf.created_at);
            const doMesSelecionado =
              data.getFullYear() === mesRef.ano &&
              data.getMonth() === mesRef.mes;
            return (
              <article key={nf.id} className="nf2-card">
                <div className="nf2-avatar" aria-hidden="true">
                  {iniciaisDoNome(nf.paciente_nome)}
                </div>
                <div className="nf2-body">
                  <div className="nf2-name">
                    {formatarNomeProprio(nf.paciente_nome)} ·{' '}
                    {formatarMoeda(nf.valor)}
                    {!doMesSelecionado && (
                      <span className="nf2-pill">
                        {nomeDoMes(data.getFullYear(), data.getMonth())}/
                        {data.getFullYear()}
                      </span>
                    )}
                  </div>
                  <div className="nf2-meta">
                    {formatarData(nf.created_at)} · {nf.cpf_cnpj_tomador}
                  </div>
                  <p className="nf2-desc">{nf.descricao_servico}</p>
                  <div className="nf2-actions">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => handleAbrirRascunho(nf)}
                    >
                      Abrir
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

import { useMemo, useState } from 'react';

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatarPercentual(valor: number): string {
  return `${valor.toFixed(1).replace('.', ',')}%`;
}

function calcularIrpfMensalEstimado(baseCalculo: number): number {
  if (baseCalculo <= 0) return 0;

  // Faixas progressivas de referência para simulação orientativa
  if (baseCalculo <= 2259.2) return 0;
  if (baseCalculo <= 2826.65) return baseCalculo * 0.075 - 169.44;
  if (baseCalculo <= 3751.05) return baseCalculo * 0.15 - 381.44;
  if (baseCalculo <= 4664.68) return baseCalculo * 0.225 - 662.77;
  return Math.max(0, baseCalculo * 0.275 - 896.0);
}

export function SimuladorTributarioView() {
  const [faturamentoMensalTexto, setFaturamentoMensalTexto] = useState('12000');
  const [despesasMensaisTexto, setDespesasMensaisTexto] = useState('2000');
  const [percentualProLaboreTexto, setPercentualProLaboreTexto] =
    useState('28');
  const [aliquotaSimplesTexto, setAliquotaSimplesTexto] = useState('6');
  const [aliquotaIssPfTexto, setAliquotaIssPfTexto] = useState('5');

  const simulacao = useMemo(() => {
    const faturamento = Math.max(
      0,
      Number(faturamentoMensalTexto.replace(',', '.')) || 0,
    );
    const despesas = Math.max(
      0,
      Number(despesasMensaisTexto.replace(',', '.')) || 0,
    );
    const percProLabore = Math.min(
      100,
      Math.max(0, Number(percentualProLaboreTexto.replace(',', '.')) || 0),
    );
    const aliqSimples = Math.min(
      40,
      Math.max(0, Number(aliquotaSimplesTexto.replace(',', '.')) || 0),
    );
    const aliqIssPf = Math.min(
      10,
      Math.max(0, Number(aliquotaIssPfTexto.replace(',', '.')) || 0),
    );

    // Pessoa Física (estimativa simplificada: INSS autônomo sobre base/teto + ISS + IRPF)
    const tetoInssRef = 7786.02;
    const baseInssPf = Math.min(faturamento, tetoInssRef);
    const inssPf = baseInssPf * 0.2;
    const issPf = faturamento * (aliqIssPf / 100);
    const baseIrpfPf = Math.max(0, faturamento - despesas - inssPf);
    const irpfPf = calcularIrpfMensalEstimado(baseIrpfPf);
    const totalImpostosPf = inssPf + issPf + irpfPf;
    const liquidoPf = faturamento - despesas - totalImpostosPf;
    const cargaEfetivaPf =
      faturamento > 0 ? (totalImpostosPf / faturamento) * 100 : 0;

    // Pessoa Jurídica (Simples Nacional + Pró-labore + INSS 11% sobre pró-labore)
    const proLabore = faturamento * (percProLabore / 100);
    const inssProLabore = proLabore * 0.11;
    const impostoSimples = faturamento * (aliqSimples / 100);
    const totalImpostosPj = impostoSimples + inssProLabore;
    const liquidoPj = faturamento - despesas - totalImpostosPj;
    const cargaEfetivaPj =
      faturamento > 0 ? (totalImpostosPj / faturamento) * 100 : 0;

    const atingeFatorR = percProLabore >= 28;
    const diferencaLiquidaMensal = liquidoPj - liquidoPf;

    return {
      faturamento,
      despesas,
      percProLabore,
      atingeFatorR,
      inssPf,
      issPf,
      irpfPf,
      totalImpostosPf,
      liquidoPf,
      cargaEfetivaPf,
      proLabore,
      inssProLabore,
      impostoSimples,
      totalImpostosPj,
      liquidoPj,
      cargaEfetivaPj,
      diferencaLiquidaMensal,
    };
  }, [
    faturamentoMensalTexto,
    despesasMensaisTexto,
    percentualProLaboreTexto,
    aliquotaSimplesTexto,
    aliquotaIssPfTexto,
  ]);

  return (
    <section>
      <h2>Simulador Tributário (Pessoa Física vs. CNPJ)</h2>

      <div className="card">
        <h3>Parâmetros da Simulação Mensal</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="sim-faturamento">Faturamento bruto mensal (R$)</label>
            <input
              id="sim-faturamento"
              type="text"
              value={faturamentoMensalTexto}
              onChange={(e) => setFaturamentoMensalTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-despesas">
              Despesas operacionais / dedutíveis (R$)
            </label>
            <input
              id="sim-despesas"
              type="text"
              value={despesasMensaisTexto}
              onChange={(e) => setDespesasMensaisTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-prolabore">
              Pró-labore no CNPJ (% do faturamento)
            </label>
            <input
              id="sim-prolabore"
              type="text"
              value={percentualProLaboreTexto}
              onChange={(e) => setPercentualProLaboreTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-simples">
              Alíquota estimada Simples Nacional (%)
            </label>
            <input
              id="sim-simples"
              type="text"
              value={aliquotaSimplesTexto}
              onChange={(e) => setAliquotaSimplesTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-iss-pf">ISS municipal Pessoa Física (%)</label>
            <input
              id="sim-iss-pf"
              type="text"
              value={aliquotaIssPfTexto}
              onChange={(e) => setAliquotaIssPfTexto(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="summary-grid">
        <div className="summary-box">
          <span className="summary-label">Líquido Estimado (PF)</span>
          <span className="summary-value">
            {formatarMoeda(simulacao.liquidoPf)}
          </span>
        </div>
        <div className="summary-box">
          <span className="summary-label">Líquido Estimado (CNPJ)</span>
          <span className="summary-value">
            {formatarMoeda(simulacao.liquidoPj)}
          </span>
        </div>
        <div className="summary-box">
          <span className="summary-label">Diferença Mensal (CNPJ - PF)</span>
          <span className="summary-value">
            {formatarMoeda(simulacao.diferencaLiquidaMensal)}
          </span>
        </div>
        <div className="summary-box">
          <span className="summary-label">Regra do Fator R (28%)</span>
          <span className="summary-value">
            {simulacao.atingeFatorR ? 'Atingido (Anexo III)' : 'Abaixo de 28%'}
          </span>
        </div>
      </div>

      <div className="table-wrap" style={{ marginBottom: '16px' }}>
        <table>
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Pessoa Física (PF)</th>
              <th>Pessoa Jurídica (CNPJ)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Imposto / Tributo Principal</strong>
              </td>
              <td>IRPF: {formatarMoeda(simulacao.irpfPf)}</td>
              <td>Simples: {formatarMoeda(simulacao.impostoSimples)}</td>
            </tr>
            <tr>
              <td>
                <strong>Previdência / ISS</strong>
              </td>
              <td>
                INSS: {formatarMoeda(simulacao.inssPf)} + ISS:{' '}
                {formatarMoeda(simulacao.issPf)}
              </td>
              <td>
                Pró-labore: {formatarMoeda(simulacao.proLabore)} (INSS 11%:{' '}
                {formatarMoeda(simulacao.inssProLabore)})
              </td>
            </tr>
            <tr>
              <td>
                <strong>Total de Encargos/Tributos</strong>
              </td>
              <td>{formatarMoeda(simulacao.totalImpostosPf)}</td>
              <td>{formatarMoeda(simulacao.totalImpostosPj)}</td>
            </tr>
            <tr>
              <td>
                <strong>Carga Tributária Efetiva</strong>
              </td>
              <td>{formatarPercentual(simulacao.cargaEfetivaPf)}</td>
              <td>{formatarPercentual(simulacao.cargaEfetivaPj)}</td>
            </tr>
            <tr>
              <td>
                <strong>Resultado Líquido Estimado</strong>
              </td>
              <td>
                <strong>{formatarMoeda(simulacao.liquidoPf)}</strong>
              </td>
              <td>
                <strong>{formatarMoeda(simulacao.liquidoPj)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Orientações para Fisioterapeutas (PF x CNPJ)</h3>
        <p style={{ marginTop: 0 }}>
          Em serviços de fisioterapia no Simples Nacional, o{' '}
          <strong>Fator R</strong> compara a folha/pró-labore dos últimos 12
          meses com a receita bruta do mesmo período. Quando atinge{' '}
          <strong>28% ou mais</strong>, a atividade pode se enquadrar no{' '}
          <strong>Anexo III</strong> (alíquotas iniciais menores), em vez do{' '}
          <strong>Anexo V</strong>.
        </p>
        <p style={{ marginBottom: 0, color: 'var(--muted)' }}>
          Simulação educacional e gerencial. Regras municipais de ISS, livro
          caixa, deduções, lucros isentos e enquadramento oficial devem ser
          validados com um contador.
        </p>
      </div>
    </section>
  );
}
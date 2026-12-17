import { useMemo, useState } from 'react';

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function calcularIrpfMensalEstimado(baseCalculo: number): number {
  if (baseCalculo <= 0) return 0;

  if (baseCalculo <= 2259.2) return 0;
  if (baseCalculo <= 2826.65) return baseCalculo * 0.075 - 169.44;
  if (baseCalculo <= 3751.05) return baseCalculo * 0.15 - 381.44;
  if (baseCalculo <= 4664.68) return baseCalculo * 0.225 - 662.77;
  return Math.max(0, baseCalculo * 0.275 - 896.0);
}

export function SimuladorTributarioView() {
  const [faturamentoTexto, setFaturamentoTexto] = useState('12000');
  const [despesasTexto, setDespesasTexto] = useState('2000');
  const [issPfTexto, setIssPfTexto] = useState('5');
  const [simplesTexto, setSimplesTexto] = useState('6');
  const [proLaboreTexto, setProLaboreTexto] = useState('28');

  const resultado = useMemo(() => {
    const faturamento = Math.max(
      0,
      Number(faturamentoTexto.replace(',', '.')) || 0,
    );
    const despesas = Math.max(
      0,
      Number(despesasTexto.replace(',', '.')) || 0,
    );
    const aliqIssPf = Math.min(
      15,
      Math.max(0, Number(issPfTexto.replace(',', '.')) || 0),
    );
    const aliqSimples = Math.min(
      40,
      Math.max(0, Number(simplesTexto.replace(',', '.')) || 0),
    );
    const percProLabore = Math.min(
      100,
      Math.max(0, Number(proLaboreTexto.replace(',', '.')) || 0),
    );

    // Pessoa Física (impostos/encargos estimados: INSS + ISS + IRPF)
    const tetoInssRef = 7786.02;
    const inssPf = Math.min(faturamento, tetoInssRef) * 0.2;
    const issPf = faturamento * (aliqIssPf / 100);
    const baseIrpfPf = Math.max(0, faturamento - despesas - inssPf);
    const irpfPf = calcularIrpfMensalEstimado(baseIrpfPf);
    const impostoPf = inssPf + issPf + irpfPf;
    const liquidoPf = faturamento - despesas - impostoPf;

    // CNPJ (Simples Nacional + INSS 11% sobre pró-labore)
    const proLabore = faturamento * (percProLabore / 100);
    const inssPj = proLabore * 0.11;
    const simplesPj = faturamento * (aliqSimples / 100);
    const impostoPj = simplesPj + inssPj;
    const liquidoPj = faturamento - despesas - impostoPj;

    const diferencaImposto = impostoPf - impostoPj;

    return {
      impostoPf,
      liquidoPf,
      impostoPj,
      liquidoPj,
      diferencaImposto,
    };
  }, [
    faturamentoTexto,
    despesasTexto,
    issPfTexto,
    simplesTexto,
    proLaboreTexto,
  ]);

  return (
    <section>
      <h2>Simulador Tributário</h2>

      <div className="card">
        <h3>Dados do Mês</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="sim-fat">Faturamento mensal (R$)</label>
            <input
              id="sim-fat"
              type="text"
              value={faturamentoTexto}
              onChange={(e) => setFaturamentoTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-desp">Despesas mensais (R$)</label>
            <input
              id="sim-desp"
              type="text"
              value={despesasTexto}
              onChange={(e) => setDespesasTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-iss">ISS na Pessoa Física (%)</label>
            <input
              id="sim-iss"
              type="text"
              value={issPfTexto}
              onChange={(e) => setIssPfTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-simples">Simples Nacional no CNPJ (%)</label>
            <input
              id="sim-simples"
              type="text"
              value={simplesTexto}
              onChange={(e) => setSimplesTexto(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="sim-prolabore">Pró-labore no CNPJ (%)</label>
            <input
              id="sim-prolabore"
              type="text"
              value={proLaboreTexto}
              onChange={(e) => setProLaboreTexto(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="summary-grid">
        <div className="summary-box">
          <span className="summary-label">Imposto na Pessoa Física</span>
          <span className="summary-value">
            {formatarMoeda(resultado.impostoPf)}
          </span>
          <small style={{ color: 'var(--muted)' }}>
            Sobra líquido: {formatarMoeda(resultado.liquidoPf)}
          </small>
        </div>

        <div className="summary-box">
          <span className="summary-label">Imposto no CNPJ</span>
          <span className="summary-value">
            {formatarMoeda(resultado.impostoPj)}
          </span>
          <small style={{ color: 'var(--muted)' }}>
            Sobra líquido: {formatarMoeda(resultado.liquidoPj)}
          </small>
        </div>

        <div className="summary-box">
          <span className="summary-label">Diferença de Imposto (PF - CNPJ)</span>
          <span className="summary-value">
            {formatarMoeda(resultado.diferencaImposto)}
          </span>
          <small style={{ color: 'var(--muted)' }}>
            {resultado.diferencaImposto > 0
              ? 'CNPJ paga menos imposto no mês'
              : resultado.diferencaImposto < 0
                ? 'PF paga menos imposto no mês'
                : 'Mesmo valor de imposto'}
          </small>
        </div>
      </div>
    </section>
  );
}

export default SimuladorTributarioView;
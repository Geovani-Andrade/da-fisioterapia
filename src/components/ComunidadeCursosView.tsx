import { useState, type FormEvent } from 'react';

interface InscricaoNewsletter {
  id: string;
  nome: string;
  contato: string;
  perfil: 'Paciente' | 'Fisioterapeuta' | 'Empresa';
}

interface EncontroEvento {
  id: string;
  titulo: string;
  dataTexto: string;
  formato: 'Presencial' | 'Online';
  vagas: number;
  inscritos: number;
}

interface ParceriaEmpresa {
  id: string;
  empresa: string;
  beneficio: string;
  status: 'Ativa' | 'Em negociação';
}

interface CursoAula {
  id: string;
  titulo: string;
  publico: string;
  aulasConcluidas: number;
  totalAulas: number;
}

export function ComunidadeCursosView() {
  const [nomeNews, setNomeNews] = useState('');
  const [contatoNews, setContatoNews] = useState('');
  const [perfilNews, setPerfilNews] = useState<
    'Paciente' | 'Fisioterapeuta' | 'Empresa'
  >('Paciente');

  const [inscritos, setInscritos] = useState<InscricaoNewsletter[]>([
    {
      id: 'n1',
      nome: 'Ana Paula Costa',
      contato: 'ana.costa@exemplo.com',
      perfil: 'Paciente',
    },
  ]);

  const [eventos] = useState<EncontroEvento[]>([
    {
      id: 'e1',
      titulo: 'Encontro Clínico: Mobilidade, Postura e Dor Lombar',
      dataTexto: '18/01/2027 · 09h',
      formato: 'Presencial',
      vagas: 25,
      inscritos: 14,
    },
    {
      id: 'e2',
      titulo: 'Workshop Online: Gestão e Precificação para Fisioterapeutas',
      dataTexto: '04/02/2027 · 19h',
      formato: 'Online',
      vagas: 50,
      inscritos: 28,
    },
  ]);

  const [parcerias] = useState<ParceriaEmpresa[]>([
    {
      id: 'p1',
      empresa: 'Vale do Sapucaí Logística',
      beneficio: '15% de desconto em sessões para colaboradores e ergonomia',
      status: 'Ativa',
    },
    {
      id: 'p2',
      empresa: 'Colégio Serra Azul',
      beneficio: 'Pacote de prevenção postural e palestras semestrais',
      status: 'Em negociação',
    },
  ]);

  const [cursos] = useState<CursoAula[]>([
    {
      id: 'c1',
      titulo: 'Cuidados Domiciliares e Prevenção de Quedas',
      publico: 'Pacientes e familiares',
      aulasConcluidas: 3,
      totalAulas: 6,
    },
    {
      id: 'c2',
      titulo: 'Rotina Clínica, Organização Financeira e Carreira na Fisio',
      publico: 'Fisioterapeutas e estudantes',
      aulasConcluidas: 2,
      totalAulas: 8,
    },
  ]);

  const [aviso, setAviso] = useState<string | null>(null);

  function handleInscreverNewsletter(e: FormEvent) {
    e.preventDefault();
    if (!nomeNews.trim() || !contatoNews.trim()) return;

    setInscritos((atual) => [
      {
        id: String(Date.now()),
        nome: nomeNews.trim(),
        contato: contatoNews.trim(),
        perfil: perfilNews,
      },
      ...atual,
    ]);

    setAviso(`Inscrição registrada para ${nomeNews.trim()} (${perfilNews}).`);
    setNomeNews('');
    setContatoNews('');
  }

  return (
    <section>
      <h2>Newsletter, Eventos, Parcerias e Cursos</h2>

      {aviso && (
        <div className="alert-success" role="status">
          {aviso}
        </div>
      )}

      <div className="card">
        <h3>Newsletter da Página Inicial</h3>
        <form onSubmit={handleInscreverNewsletter} className="form-grid">
          <div className="field">
            <label htmlFor="news-nome">Nome</label>
            <input
              id="news-nome"
              type="text"
              value={nomeNews}
              onChange={(e) => setNomeNews(e.target.value)}
              placeholder="Nome completo"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="news-contato">E-mail ou WhatsApp</label>
            <input
              id="news-contato"
              type="text"
              value={contatoNews}
              onChange={(e) => setContatoNews(e.target.value)}
              placeholder="Ex.: nome@email.com ou (35) 99999-9999"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="news-perfil">Perfil</label>
            <select
              id="news-perfil"
              value={perfilNews}
              onChange={(e) =>
                setPerfilNews(
                  e.target.value as 'Paciente' | 'Fisioterapeuta' | 'Empresa',
                )
              }
            >
              <option value="Paciente">Paciente</option>
              <option value="Fisioterapeuta">Fisioterapeuta</option>
              <option value="Empresa">Empresa</option>
            </select>
          </div>

          <div className="field">
            <button type="submit" className="btn btn-primary">
              Inscrever na Newsletter
            </button>
          </div>
        </form>

        <div style={{ marginTop: '14px' }}>
          <h4>Inscritos recentes ({inscritos.length})</h4>
          <ul className="day-list">
            {inscritos.map((item) => (
              <li key={item.id} className="day-list-item">
                <div className="day-list-info">
                  <strong>{item.nome}</strong>
                  <span>· {item.contato}</span>
                </div>
                <span className="badge badge-pago">{item.perfil}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="card">
        <h3>Encontros e Eventos</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Evento</th>
                <th>Data / Horário</th>
                <th>Formato</th>
                <th>Ocupação</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {eventos.map((ev) => (
                <tr key={ev.id}>
                  <td>
                    <strong>{ev.titulo}</strong>
                  </td>
                  <td>{ev.dataTexto}</td>
                  <td>{ev.formato}</td>
                  <td>
                    {ev.inscritos}/{ev.vagas} vagas
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        setAviso(`Interesse registrado no evento "${ev.titulo}".`)
                      }
                    >
                      Registrar Interesse
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Parcerias com Empresas</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Empresa Parceira</th>
                <th>Condição / Benefício</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {parcerias.map((par) => (
                <tr key={par.id}>
                  <td>
                    <strong>{par.empresa}</strong>
                  </td>
                  <td>{par.beneficio}</td>
                  <td>
                    <span
                      className={`badge ${
                        par.status === 'Ativa'
                          ? 'badge-realizado'
                          : 'badge-pendente'
                      }`}
                    >
                      {par.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Aulas e Cursos</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Curso / Trilha</th>
                <th>Público</th>
                <th>Progresso</th>
              </tr>
            </thead>
            <tbody>
              {cursos.map((curso) => (
                <tr key={curso.id}>
                  <td>
                    <strong>{curso.titulo}</strong>
                  </td>
                  <td>{curso.publico}</td>
                  <td>
                    {curso.aulasConcluidas} de {curso.totalAulas} aulas
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
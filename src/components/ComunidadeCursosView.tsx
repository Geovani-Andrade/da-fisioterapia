import { useEffect, useState, type FormEvent } from 'react';
import {
  inscreverNewsletter,
  listarInscritosNewsletter,
} from '../services/clinicaService';
import { supabase } from '../services/supabase';
import type {
  NewsletterInscrito,
  PerfilNewsletter,
} from '../types/clinica';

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
  const [perfilNews, setPerfilNews] = useState<PerfilNewsletter>('Paciente');

  const [autenticado, setAutenticado] = useState(false);
  const [inscritos, setInscritos] = useState<NewsletterInscrito[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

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
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;

    async function sincronizarSessaoEInscritos(temSessao: boolean) {
      if (!ativo) return;
      setAutenticado(temSessao);

      if (!temSessao) {
        setInscritos([]);
        setCarregando(false);
        return;
      }

      try {
        setCarregando(true);
        setErro(null);
        const lista = await listarInscritosNewsletter();
        if (ativo) {
          setInscritos(lista);
        }
      } catch (err) {
        if (ativo) {
          setErro(
            err instanceof Error
              ? err.message
              : 'Erro ao carregar inscritos da newsletter.',
          );
        }
      } finally {
        if (ativo) {
          setCarregando(false);
        }
      }
    }

    async function iniciar() {
      const { data } = await supabase.auth.getSession();
      await sincronizarSessaoEInscritos(Boolean(data.session));
    }

    void iniciar();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, novaSessao) => {
      void sincronizarSessaoEInscritos(Boolean(novaSessao));
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleInscreverNewsletter(e: FormEvent) {
    e.preventDefault();
    if (!nomeNews.trim() || !contatoNews.trim()) return;

    try {
      setSalvando(true);
      setErro(null);
      setAviso(null);

      const novo = await inscreverNewsletter(
        nomeNews,
        contatoNews,
        perfilNews,
      );

      if (autenticado && novo) {
        setInscritos((atual) => [novo, ...atual]);
      }

      setAviso(`Inscrição salva com sucesso para ${nomeNews.trim()} (${perfilNews}).`);
      setNomeNews('');
      setContatoNews('');
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao salvar inscrição.',
      );
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section>
      <h2>Newsletter, Eventos, Parcerias e Cursos</h2>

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
                setPerfilNews(e.target.value as PerfilNewsletter)
              }
            >
              <option value="Paciente">Paciente</option>
              <option value="Fisioterapeuta">Fisioterapeuta</option>
              <option value="Empresa">Empresa</option>
            </select>
          </div>

          <div className="field">
            <button type="submit" className="btn btn-primary" disabled={salvando}>
              {salvando ? 'Salvando...' : 'Inscrever na Newsletter'}
            </button>
          </div>
        </form>

        {autenticado && (
          <div style={{ marginTop: '14px' }}>
            <h4>Inscritos salvos ({inscritos.length})</h4>
            {carregando ? (
              <p>Carregando inscritos...</p>
            ) : inscritos.length === 0 ? (
              <p>Nenhum inscrito cadastrado ainda.</p>
            ) : (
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
            )}
          </div>
        )}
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
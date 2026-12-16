import { useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  inscreverNewsletter,
  listarInscritosNewsletter,
} from '../services/clinicaService';
import { supabase } from '../services/supabase';
import type {
  NewsletterInscrito,
  PerfilNewsletter,
} from '../types/clinica';

interface PostMural {
  id: string;
  titulo: string;
  dataTexto: string;
  categoria: 'Aviso' | 'Equipamento' | 'Comemoração' | 'Dia a dia';
  mensagem: string;
  autor: string;
  imagemUrl?: string;
}

const EMAIL_DEV = 'geovani.95.ga@gmail.com';

export function MuralView() {
  const [nomeNews, setNomeNews] = useState('');
  const [contatoNews, setContatoNews] = useState('');
  const [perfilNews, setPerfilNews] = useState<PerfilNewsletter>('Paciente');

  const [ehDev, setEhDev] = useState(false);
  const [podePublicar, setPodePublicar] = useState(false);
  const [inscritos, setInscritos] = useState<NewsletterInscrito[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  const [tituloPost, setTituloPost] = useState('');
  const [categoriaPost, setCategoriaPost] =
    useState<PostMural['categoria']>('Aviso');
  const [mensagemPost, setMensagemPost] = useState('');
  const [imagemUrlPost, setImagemUrlPost] = useState('');
  const [autorPost, setAutorPost] = useState('Equipe DA Fisioterapia');

  const [posts, setPosts] = useState<PostMural[]>([
    {
      id: 'post-natal',
      titulo: 'Boas Festas e Recesso de Fim de Ano',
      dataTexto: 'Dezembro · 2026',
      categoria: 'Comemoração',
      mensagem:
        'Desejamos um Feliz Natal e um Ano Novo repleto de saúde, movimento e bem-estar a todos os nossos pacientes e familiares!',
      autor: 'Equipe DA Fisioterapia',
    },
    {
      id: 'post-equipamento',
      titulo: 'Novos Recursos de Reabilitação na Clínica',
      dataTexto: 'Novidade na Clínica',
      categoria: 'Equipamento',
      mensagem:
        'Incorporamos novos equipamentos para potencializar a recuperação funcional, analgesia e fortalecimento muscular nos atendimentos.',
      autor: 'Equipe DA Fisioterapia',
    },
  ]);

  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;

    async function sincronizarSessao(sessao: Session | null) {
      if (!ativo) return;

      if (!sessao) {
        setEhDev(false);
        setPodePublicar(false);
        setInscritos([]);
        setCarregando(false);
        return;
      }

      const emailAtual = (sessao.user.email || '').trim().toLowerCase();
      const metaTipo = sessao.user.user_metadata?.tipo_perfil;

      const { data: perfilData } = await supabase
        .from('perfis')
        .select('tipo_perfil, nome_completo')
        .eq('id', sessao.user.id)
        .maybeSingle();

      if (!ativo) return;

      const tipoResolvido = perfilData?.tipo_perfil || metaTipo || 'paciente';
      const isDevAccount =
        tipoResolvido === 'dev' || emailAtual === EMAIL_DEV;
      const isFisioOuDev =
        isDevAccount || tipoResolvido === 'fisioterapeuta';

      setEhDev(isDevAccount);
      setPodePublicar(isFisioOuDev);
      if (perfilData?.nome_completo) {
        setAutorPost(perfilData.nome_completo);
      }

      if (!isDevAccount) {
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
      await sincronizarSessao(data.session ?? null);
    }

    void iniciar();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, novaSessao) => {
      void sincronizarSessao(novaSessao ?? null);
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  function handlePublicarAviso(e: FormEvent) {
    e.preventDefault();
    if (!tituloPost.trim() || !mensagemPost.trim()) return;

    const novoPost: PostMural = {
      id: `post-${Date.now()}`,
      titulo: tituloPost.trim(),
      dataTexto: new Date().toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }),
      categoria: categoriaPost,
      mensagem: mensagemPost.trim(),
      autor: autorPost.trim() || 'Equipe DA Fisioterapia',
      imagemUrl: imagemUrlPost.trim() || undefined,
    };

    setPosts((atual) => [novoPost, ...atual]);
    setTituloPost('');
    setMensagemPost('');
    setImagemUrlPost('');
    setAviso('Publicação adicionada ao mural de novidades.');
  }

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

      if (ehDev && novo) {
        setInscritos((atual) => [novo, ...atual]);
      }

      setAviso(
        `Inscrição salva com sucesso para ${nomeNews.trim()} (${perfilNews}).`,
      );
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
      <h2>Mural</h2>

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

      {podePublicar && (
        <div className="card">
          <h3>Publicar no Mural</h3>
          <form onSubmit={handlePublicarAviso} className="form-grid">
            <div className="field">
              <label htmlFor="post-titulo">Título</label>
              <input
                id="post-titulo"
                type="text"
                value={tituloPost}
                onChange={(e) => setTituloPost(e.target.value)}
                placeholder="Ex.: Novo equipamento, Feliz Natal, Aviso..."
                required
              />
            </div>

            <div className="field">
              <label htmlFor="post-categoria">Categoria</label>
              <select
                id="post-categoria"
                value={categoriaPost}
                onChange={(e) =>
                  setCategoriaPost(e.target.value as PostMural['categoria'])
                }
              >
                <option value="Aviso">Aviso</option>
                <option value="Equipamento">Equipamento</option>
                <option value="Comemoração">Comemoração</option>
                <option value="Dia a dia">Dia a dia</option>
              </select>
            </div>

            <div className="field field-full">
              <label htmlFor="post-mensagem">Mensagem</label>
              <textarea
                id="post-mensagem"
                rows={3}
                value={mensagemPost}
                onChange={(e) => setMensagemPost(e.target.value)}
                placeholder="Escreva o comunicado, felicitação ou novidade da clínica..."
                required
              />
            </div>

            <div className="field field-full">
              <label htmlFor="post-imagem">Link da foto (opcional)</label>
              <input
                id="post-imagem"
                type="url"
                value={imagemUrlPost}
                onChange={(e) => setImagemUrlPost(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="field">
              <button type="submit" className="btn btn-primary">
                Publicar no Mural
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="card">
        <h3>Notícias e Avisos</h3>
        <div style={{ display: 'grid', gap: '14px' }}>
          {posts.map((post) => (
            <article
              key={post.id}
              style={{
                border: '1px solid var(--border, #e2e8f0)',
                borderRadius: '10px',
                padding: '14px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                  marginBottom: '6px',
                }}
              >
                <strong style={{ fontSize: '1.02rem' }}>{post.titulo}</strong>
                <span className="badge badge-pago">{post.categoria}</span>
              </div>

              {post.imagemUrl && (
                <img
                  src={post.imagemUrl}
                  alt={post.titulo}
                  style={{
                    width: '100%',
                    maxHeight: '320px',
                    objectFit: 'cover',
                    borderRadius: '8px',
                    margin: '8px 0',
                  }}
                />
              )}

              <p style={{ margin: '6px 0 8px' }}>{post.mensagem}</p>
              <small style={{ color: 'var(--muted)' }}>
                {post.autor} · {post.dataTexto}
              </small>
            </article>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Receber Novidades da Clínica</h3>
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
              {salvando ? 'Salvando...' : 'Inscrever'}
            </button>
          </div>
        </form>

        {ehDev && (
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
    </section>
  );
}
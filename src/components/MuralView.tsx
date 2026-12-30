import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  criarPostMural,
  excluirPostMural,
  inscreverNewsletter,
  listarInscritosNewsletter,
  listarPostsMural,
  moderarPostMural,
  uploadFotoMural,
  type CategoriaMural,
  type MuralPost,
  type PublicoAlvoMural,
} from '../services/clinicaService';
import { supabase } from '../services/supabase';
import type {
  NewsletterInscrito,
  PerfilNewsletter,
} from '../types/clinica';

const EMAIL_DEV = 'geovani.95.ga@gmail.com';

const POSTS_EXEMPLO_INICIAL: MuralPost[] = [
  {
    id: 'exemplo-natal',
    titulo: 'Boas Festas e Recesso de Fim de Ano',
    categoria: 'Comemoração',
    mensagem:
      'Desejamos um Feliz Natal e um Ano Novo repleto de saúde, movimento e bem-estar a todos os nossos pacientes e familiares!',
    imagem_url: null,
    destaque_importante: true,
    publico_alvo: 'geral',
    autor_id: null,
    autor_nome: 'Equipe Viver Melhor Fisioterapia',
    status: 'aprovado',
    criado_em: '2026-12-16T12:00:00.000Z',
    aprovado_em: '2026-12-16T12:00:00.000Z',
  },
  {
    id: 'exemplo-equipamento',
    titulo: 'Novos Recursos de Reabilitação na Clínica',
    categoria: 'Equipamento',
    mensagem:
      'Incorporamos novos equipamentos para potencializar a recuperação funcional, analgesia e fortalecimento muscular nos atendimentos.',
    imagem_url: null,
    destaque_importante: false,
    publico_alvo: 'geral',
    autor_id: null,
    autor_nome: 'Equipe Viver Melhor Fisioterapia',
    status: 'aprovado',
    criado_em: '2026-12-15T12:00:00.000Z',
    aprovado_em: '2026-12-15T12:00:00.000Z',
  },
];

function formatarDataPost(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return 'Recentemente';
  return data.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function MuralView() {
  const [sessaoAtual, setSessaoAtual] = useState<Session | null>(null);
  const [tipoPerfil, setTipoPerfil] = useState<
    'paciente' | 'fisioterapeuta' | 'dev'
  >('paciente');
  const [fisioVinculadaId, setFisioVinculadaId] = useState<string | null>(null);
  const [nomeAutorPadrao, setNomeAutorPadrao] = useState(
    'Equipe Viver Melhor Fisioterapia',
  );

  const [posts, setPosts] = useState<MuralPost[]>([]);
  const [carregandoMural, setCarregandoMural] = useState(true);

  const [tituloPost, setTituloPost] = useState('');
  const [categoriaPost, setCategoriaPost] = useState<CategoriaMural>('Aviso');
  const [publicoAlvoPost, setPublicoAlvoPost] =
    useState<PublicoAlvoMural>('geral');
  const [destaqueImportante, setDestaqueImportante] = useState(false);
  const [mensagemPost, setMensagemPost] = useState('');
  const [arquivoFoto, setArquivoFoto] = useState<File | null>(null);
  const [previewFoto, setPreviewFoto] = useState<string | null>(null);
  const [publicando, setPublicando] = useState(false);
  const [formularioAberto, setFormularioAberto] = useState(false);
  const inputFotoRef = useRef<HTMLInputElement | null>(null);
  const [moderandoId, setModerandoId] = useState<string | null>(null);

  const [nomeNews, setNomeNews] = useState('');
  const [contatoNews, setContatoNews] = useState('');
  const [perfilNews, setPerfilNews] = useState<PerfilNewsletter>('Paciente');
  const [inscritos, setInscritos] = useState<NewsletterInscrito[]>([]);
  const [carregandoInscritos, setCarregandoInscritos] = useState(false);
  const [salvandoNews, setSalvandoNews] = useState(false);

  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const emailUsuario = (sessaoAtual?.user.email || '').trim().toLowerCase();
  const ehDev =
    Boolean(sessaoAtual) &&
    (tipoPerfil === 'dev' || emailUsuario === EMAIL_DEV);
  const [statusAprovacao, setStatusAprovacao] = useState<string | null>(null);
  const ehFisioterapeuta =
    Boolean(sessaoAtual) &&
    (ehDev ||
      (tipoPerfil === 'fisioterapeuta' && statusAprovacao === 'aprovado'));

  useEffect(() => {
    return () => {
      if (previewFoto) {
        URL.revokeObjectURL(previewFoto);
      }
    };
  }, [previewFoto]);

  useEffect(() => {
    let ativo = true;

    async function carregarDados(sessao: Session | null) {
      if (!ativo) return;
      setSessaoAtual(sessao);
      setCarregandoMural(true);
      setErro(null);

      let perfilResolvido: 'paciente' | 'fisioterapeuta' | 'dev' = 'paciente';
      let fisioIdPaciente: string | null = null;
      let nomeExibicao = 'Equipe Viver Melhor Fisioterapia';
      let isDevConta = false;
      let statusResolvido: string | null = null;

      if (sessao) {
        const emailAtual = (sessao.user.email || '').trim().toLowerCase();
        const metaTipo = sessao.user.user_metadata?.tipo_perfil;
        const metaNome = sessao.user.user_metadata?.nome_completo;
        const metaFisioId = sessao.user.user_metadata?.fisioterapeuta_id;

        const { data: perfilData } = await supabase
          .from('perfis')
          .select('tipo_perfil, nome_completo, fisioterapeuta_id, status_aprovacao')
          .eq('id', sessao.user.id)
          .maybeSingle();

        if (!ativo) return;

        statusResolvido =
          (perfilData as { status_aprovacao?: string | null } | null)
            ?.status_aprovacao ?? null;
        const tipoBruto = perfilData?.tipo_perfil || metaTipo || 'paciente';
        isDevConta = tipoBruto === 'dev' || emailAtual === EMAIL_DEV;
        perfilResolvido = isDevConta
          ? 'dev'
          : tipoBruto === 'fisioterapeuta'
            ? 'fisioterapeuta'
            : 'paciente';

        nomeExibicao =
          perfilData?.nome_completo ||
          metaNome ||
          (isDevConta ? 'Equipe Viver Melhor Fisioterapia' : 'Fisioterapeuta');

        fisioIdPaciente =
          perfilData?.fisioterapeuta_id || metaFisioId || null;

        if (!fisioIdPaciente && perfilResolvido === 'paciente') {
          const { data: pacVinculo } = await supabase
            .from('pacientes')
            .select('fisioterapeuta_id')
            .ilike('nome_completo', nomeExibicao)
            .maybeSingle();

          if (!ativo) return;
          fisioIdPaciente = pacVinculo?.fisioterapeuta_id || null;
        }
      }

      setTipoPerfil(perfilResolvido);
      setStatusAprovacao(statusResolvido);
      setFisioVinculadaId(fisioIdPaciente);
      setNomeAutorPadrao(nomeExibicao);

      try {
        const listaPosts = await listarPostsMural();
        if (!ativo) return;
        setPosts(
          listaPosts.length > 0 ? listaPosts : POSTS_EXEMPLO_INICIAL,
        );
      } catch {
        if (!ativo) return;
        setPosts(POSTS_EXEMPLO_INICIAL);
      } finally {
        if (ativo) {
          setCarregandoMural(false);
        }
      }

      if (isDevConta) {
        setCarregandoInscritos(true);
        try {
          const listaInscritos = await listarInscritosNewsletter();
          if (ativo) {
            setInscritos(listaInscritos);
          }
        } catch {
          if (ativo) {
            setInscritos([]);
          }
        } finally {
          if (ativo) {
            setCarregandoInscritos(false);
          }
        }
      } else {
        setInscritos([]);
        setCarregandoInscritos(false);
      }
    }

    async function iniciar() {
      const { data } = await supabase.auth.getSession();
      await carregarDados(data.session ?? null);
    }

    void iniciar();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, novaSessao) => {
      void carregarDados(novaSessao ?? null);
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  function handleSelecionarFoto(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0] ?? null;
    if (previewFoto) {
      URL.revokeObjectURL(previewFoto);
      setPreviewFoto(null);
    }

    if (!arquivo) {
      setArquivoFoto(null);
      return;
    }

    if (!arquivo.type.startsWith('image/')) {
      setErro('Selecione apenas arquivos de imagem (JPG, PNG, WEBP).');
      e.target.value = '';
      setArquivoFoto(null);
      return;
    }

    setErro(null);
    setArquivoFoto(arquivo);
    setPreviewFoto(URL.createObjectURL(arquivo));
  }

  function limparFormularioPost() {
    setTituloPost('');
    setCategoriaPost('Aviso');
    setPublicoAlvoPost('geral');
    setDestaqueImportante(false);
    setMensagemPost('');
    setArquivoFoto(null);
    if (previewFoto) {
      URL.revokeObjectURL(previewFoto);
      setPreviewFoto(null);
    }
    if (inputFotoRef.current) {
      inputFotoRef.current.value = '';
    }
  }

  async function handlePublicarPost(e: FormEvent) {
    e.preventDefault();
    if (!sessaoAtual || !ehFisioterapeuta) return;
    if (!mensagemPost.trim() && !arquivoFoto) {
      setErro('Escreva uma mensagem ou anexe uma foto para publicar no mural.');
      return;
    }

    try {
      setPublicando(true);
      setErro(null);
      setAviso(null);

      let urlFoto: string | null = null;
      if (arquivoFoto) {
        urlFoto = await uploadFotoMural(arquivoFoto, sessaoAtual.user.id);
      }

      const statusInicial = 'aprovado';

      const criado = await criarPostMural({
        titulo: tituloPost.trim() || undefined,
        categoria: categoriaPost,
        mensagem:
          mensagemPost.trim() ||
          (arquivoFoto ? 'Registro fotográfico da clínica.' : ''),
        imagem_url: urlFoto,
        destaque_importante: destaqueImportante,
        publico_alvo: publicoAlvoPost,
        autor_id: sessaoAtual.user.id,
        autor_nome: nomeAutorPadrao,
        status: statusInicial,
      });

      setPosts((atual) => {
        const semExemplos = atual.filter(
          (item) => !item.id.startsWith('exemplo-'),
        );
        return [criado, ...semExemplos];
      });

      limparFormularioPost();
      setFormularioAberto(false);
      setAviso('Publicação adicionada ao Mural.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao publicar no mural.',
      );
    } finally {
      setPublicando(false);
    }
  }

  async function handleAprovarOuRejeitar(
    postId: string,
    novoStatus: 'aprovado' | 'rejeitado',
  ) {
    if (!ehDev) return;
    try {
      setModerandoId(postId);
      setErro(null);
      await moderarPostMural(postId, novoStatus);
      setPosts((atual) =>
        atual.map((item) =>
          item.id === postId
            ? {
                ...item,
                status: novoStatus,
                aprovado_em:
                  novoStatus === 'aprovado' ? new Date().toISOString() : null,
              }
            : item,
        ),
      );
      setAviso(
        novoStatus === 'aprovado'
          ? 'Publicação aprovada e exibida no Mural.'
          : 'Publicação marcada como rejeitada.',
      );
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao moderar publicação.',
      );
    } finally {
      setModerandoId(null);
    }
  }

  async function handleExcluirPost(postId: string) {
    if (!ehDev) return;
    if (!window.confirm('Excluir esta publicação do Mural?')) return;
    if (postId.startsWith('exemplo-')) {
      setPosts((atual) => atual.filter((item) => item.id !== postId));
      return;
    }

    try {
      setModerandoId(postId);
      setErro(null);
      await excluirPostMural(postId);
      setPosts((atual) => atual.filter((item) => item.id !== postId));
      setAviso('Publicação removida do Mural.');
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao excluir publicação.',
      );
    } finally {
      setModerandoId(null);
    }
  }

  async function handleInscreverNewsletter(e: FormEvent) {
    e.preventDefault();
    if (!nomeNews.trim() || !contatoNews.trim()) return;

    try {
      setSalvandoNews(true);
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
        `Cadastro salvo com sucesso para ${nomeNews.trim()} (${perfilNews}).`,
      );
      setNomeNews('');
      setContatoNews('');
    } catch (err) {
      setErro(
        err instanceof Error ? err.message : 'Erro ao salvar inscrição.',
      );
    } finally {
      setSalvandoNews(false);
    }
  }

  const postsPendentesDev = ehDev
    ? posts.filter((item) => item.status === 'pendente')
    : [];

  const postsVisiveisNoMural = posts.filter((item) => {
    if (ehDev) return item.status !== 'rejeitado' && item.status !== 'pendente';

    if (ehFisioterapeuta && sessaoAtual) {
      return (
        item.autor_id === sessaoAtual.user.id ||
        (item.status === 'aprovado' && item.publico_alvo === 'geral')
      );
    }

    if (item.status !== 'aprovado') return false;
    if (item.publico_alvo === 'geral') return true;
    if (
      item.publico_alvo === 'meus_pacientes' &&
      fisioVinculadaId &&
      item.autor_id === fisioVinculadaId
    ) {
      return true;
    }
    return false;
  });

  const postsOrdenados = [...postsVisiveisNoMural].sort((a, b) => {
    if (a.destaque_importante !== b.destaque_importante) {
      return a.destaque_importante ? -1 : 1;
    }
    return new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime();
  });

  return (
    <section>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '12px',
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>Mural</h2>
          <p
            style={{
              margin: '4px 0 0',
              color: 'var(--muted)',
              fontSize: '0.9rem',
            }}
          >
            Avisos, novidades, registros da clínica e mensagens importantes.
          </p>
        </div>
        {ehFisioterapeuta && (
          <button
            type="button"
            className="btn btn-primary mur2-nova"
            onClick={() => setFormularioAberto((aberto) => !aberto)}
          >
            {formularioAberto ? 'Fechar' : '+ Nova publicação'}
          </button>
        )}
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

      {ehDev && postsPendentesDev.length > 0 && (
        <div
          className="card"
          style={{
            borderLeft: '4px solid #d97706',
            background: 'rgba(245, 158, 11, 0.05)',
          }}
        >
          <h3>Publicações aguardando revisão ({postsPendentesDev.length})</h3>
          <div style={{ display: 'grid', gap: '12px', marginTop: '10px' }}>
            {postsPendentesDev.map((pendente) => (
              <div
                key={pendente.id}
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  border: '1px solid var(--border, #e2e8f0)',
                  background: 'var(--surface, #fff)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong>
                      {pendente.titulo || 'Publicação sem título'}
                    </strong>{' '}
                    <span className="badge badge-pendente">
                      {pendente.publico_alvo === 'meus_pacientes'
                        ? 'Apenas pacientes da fisio'
                        : 'Geral'}
                    </span>
                    {pendente.destaque_importante && (
                      <span
                        className="badge badge-cancelado"
                        style={{ marginLeft: '6px' }}
                      >
                        Aviso importante
                      </span>
                    )}
                  </div>
                  <small style={{ color: 'var(--muted)' }}>
                    Por {pendente.autor_nome} ·{' '}
                    {formatarDataPost(pendente.criado_em)}
                  </small>
                </div>

                {pendente.imagem_url && (
                  <img
                    src={pendente.imagem_url}
                    alt={pendente.titulo || 'Foto pendente'}
                    style={{
                      width: '100%',
                      maxHeight: '220px',
                      objectFit: 'cover',
                      borderRadius: '8px',
                      marginTop: '10px',
                    }}
                  />
                )}

                <p style={{ margin: '8px 0 12px' }}>{pendente.mensagem}</p>

                <div className="actions-group">
                  <button
                    type="button"
                    className="btn btn-success"
                    disabled={moderandoId === pendente.id}
                    onClick={() =>
                      void handleAprovarOuRejeitar(pendente.id, 'aprovado')
                    }
                  >
                    Publicar no Mural
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={moderandoId === pendente.id}
                    onClick={() =>
                      void handleAprovarOuRejeitar(pendente.id, 'rejeitado')
                    }
                  >
                    Recusar
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={moderandoId === pendente.id}
                    onClick={() => void handleExcluirPost(pendente.id)}
                  >
                    Excluir
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {ehFisioterapeuta && formularioAberto && (
        <div className="card mur2-form-card">
          <h3>Nova publicação</h3>
          <p
            style={{
              margin: '0 0 14px',
              fontSize: '0.86rem',
              color: 'var(--muted)',
            }}
          >
            Envie textos, fotos, avisos importantes ou recados. A publicação aparece no Mural na hora.
          </p>

          {erro && (
            <div className="alert-error" role="alert">
              {erro}
            </div>
          )}
          <form onSubmit={handlePublicarPost} className="form-grid">
            <div className="field">
              <label htmlFor="mural-titulo">Título (opcional)</label>
              <input
                id="mural-titulo"
                type="text"
                value={tituloPost}
                onChange={(e) => setTituloPost(e.target.value)}
                placeholder="Ex.: Feliz Natal, Novo equipamento..."
              />
            </div>

            <div className="field">
              <label htmlFor="mural-categoria">Tipo</label>
              <select
                id="mural-categoria"
                value={categoriaPost}
                onChange={(e) =>
                  setCategoriaPost(e.target.value as CategoriaMural)
                }
              >
                <option value="Aviso">Aviso</option>
                <option value="Dia a dia">Dia a dia</option>
                <option value="Equipamento">Equipamento</option>
                <option value="Comemoração">Comemoração</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="mural-publico">Quem pode ver</label>
              <select
                id="mural-publico"
                value={publicoAlvoPost}
                onChange={(e) =>
                  setPublicoAlvoPost(e.target.value as PublicoAlvoMural)
                }
              >
                <option value="geral">Anúncio geral (todos)</option>
                <option value="meus_pacientes">Apenas meus pacientes</option>
              </select>
            </div>

            <div className="field">
              <label className="mur2-check" htmlFor="mural-importante">
                <input
                  id="mural-importante"
                  type="checkbox"
                  checked={destaqueImportante}
                  onChange={(e) => setDestaqueImportante(e.target.checked)}
                />
                <span>Marcar como aviso importante</span>
              </label>
            </div>

            <div className="field field-full">
              <label htmlFor="mural-mensagem">Mensagem ou notícia</label>
              <textarea
                id="mural-mensagem"
                rows={3}
                value={mensagemPost}
                onChange={(e) => setMensagemPost(e.target.value)}
                placeholder="Escreva um recado, aviso da clínica, mensagem de fim de ano ou legenda da foto..."
              />
            </div>

            <div className="field field-full">
              <span className="mur2-foto-rotulo">Foto (opcional)</span>
              <label className="btn mur2-foto-btn" htmlFor="mural-foto-input">
                {arquivoFoto ? 'Trocar foto' : 'Adicionar foto'}
              </label>
              <input
                id="mural-foto-input"
                ref={inputFotoRef}
                className="mur2-foto-input"
                type="file"
                accept="image/*"
                onChange={handleSelecionarFoto}
              />
              {previewFoto && (
                <div style={{ marginTop: '10px' }}>
                  <img
                    src={previewFoto}
                    alt="Prévia da foto selecionada"
                    style={{
                      width: '100%',
                      maxHeight: '240px',
                      objectFit: 'cover',
                      borderRadius: '10px',
                      border: '1px solid var(--border, #e2e8f0)',
                    }}
                  />
                  <div style={{ marginTop: '6px' }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setArquivoFoto(null);
                        if (inputFotoRef.current) {
                          inputFotoRef.current.value = '';
                        }
                        if (previewFoto) {
                          URL.revokeObjectURL(previewFoto);
                          setPreviewFoto(null);
                        }
                      }}
                    >
                      Remover foto
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="field">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={publicando}
              >
                {publicando ? 'Publicando...' : 'Publicar'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="mur2-posts" style={{ display: 'grid', gap: '16px' }}>
        {carregandoMural ? (
          <div className="card">
            <p style={{ margin: 0 }}>Carregando mural...</p>
          </div>
        ) : postsOrdenados.length === 0 ? (
          <div className="card">
            <p style={{ margin: 0, color: 'var(--muted)' }}>
              Nenhuma publicação disponível no mural no momento.
            </p>
          </div>
        ) : (
          postsOrdenados.map((post) => {
            const ehImportante = post.destaque_importante;
            return (
              <article
                key={post.id}
                className="card"
                style={{
                  marginBottom: 0,
                  borderRadius: '14px',
                  border: ehImportante
                    ? '1.5px solid #e11d48'
                    : '1px solid var(--border, #e2e8f0)',
                  background: ehImportante
                    ? 'linear-gradient(180deg, rgba(225, 29, 72, 0.04) 0%, var(--surface, #fff) 75px)'
                    : 'var(--surface, #fff)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    flexWrap: 'wrap',
                    marginBottom: post.titulo ? '8px' : '6px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    {ehImportante && (
                      <span className="badge badge-cancelado">
                        Aviso Importante
                      </span>
                    )}
                    <span className="badge badge-pago">{post.categoria}</span>
                    {post.publico_alvo === 'meus_pacientes' && (
                      <span className="badge badge-agendado">
                        Exclusivo pacientes
                      </span>
                    )}
                    {ehDev && post.status === 'pendente' && (
                      <span className="badge badge-pendente">Pendente</span>
                    )}
                  </div>

                  <small style={{ color: 'var(--muted)' }}>
                    {formatarDataPost(post.criado_em)}
                  </small>
                </div>

                {post.titulo && (
                  <h3 style={{ margin: '0 0 8px', fontSize: '1.12rem' }}>
                    {post.titulo}
                  </h3>
                )}

                {post.imagem_url && (
                  <div style={{ margin: '10px 0 12px' }}>
                    <img
                      src={post.imagem_url}
                      alt={post.titulo || post.mensagem}
                      style={{
                        width: '100%',
                        maxHeight: '380px',
                        objectFit: 'cover',
                        borderRadius: '10px',
                        display: 'block',
                      }}
                    />
                  </div>
                )}

                <p
                  style={{
                    margin: '0 0 12px',
                    lineHeight: 1.55,
                    whiteSpace: 'pre-line',
                  }}
                >
                  {post.mensagem}
                </p>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    flexWrap: 'wrap',
                    paddingTop: '8px',
                    borderTop: '1px solid var(--border, #e2e8f0)',
                  }}
                >
                  <small style={{ color: 'var(--muted)' }}>
                    Publicado por <strong>{post.autor_nome}</strong>
                  </small>

                  {ehDev && (
                    <div className="actions-group">
                      {post.status !== 'aprovado' && (
                        <button
                          type="button"
                          className="btn btn-success"
                          disabled={moderandoId === post.id}
                          onClick={() =>
                            void handleAprovarOuRejeitar(post.id, 'aprovado')
                          }
                        >
                          Aprovar
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        disabled={moderandoId === post.id}
                        onClick={() => void handleExcluirPost(post.id)}
                      >
                        Excluir
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      {!ehFisioterapeuta && (
      <div className="card" style={{ marginTop: '16px' }}>
        <h3>Receber novidades</h3>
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
            <button
              type="submit"
              className="btn btn-primary"
              disabled={salvandoNews}
            >
              {salvandoNews ? 'Salvando...' : 'Inscrever'}
            </button>
          </div>
        </form>
      </div>
      )}

      {ehDev && (
        <details className="card mur2-inscritos">
          <summary>Inscritos na newsletter ({inscritos.length})</summary>
          <div style={{ marginTop: '12px' }}>
            {carregandoInscritos ? (
              <p>Carregando inscritos...</p>
            ) : inscritos.length === 0 ? (
              <p>Nenhum inscrito registrado ainda.</p>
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
        </details>
      )}
    </section>
  );
}
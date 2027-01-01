import { createClient } from "npm:@supabase/supabase-js@2";

// Aviso no WhatsApp quando chega solicitação nova pelo site.
//
// Como funciona, em linguagem simples:
// - O paciente solicita horário ou entra na lista de espera no site.
//   O banco, sozinho (gatilho em
//   supabase/sql/whatsapp_aviso_solicitacao.sql), coloca um aviso
//   "pendente" na fila public.whatsapp_avisos_solicitacao. O navegador
//   não chama esta função e nenhum segredo fica no site.
// - Um relógio (cron) chama esta função a cada minuto, com a senha
//   WHATSAPP_AVISO_SECRET no cabeçalho "x-aviso-secret". Sem essa
//   senha, ninguém dispara envio. Atraso máximo do aviso: ~1 minuto.
// - Solicitação de agendamento: avisa a fisioterapeuta do paciente
//   (pacientes.fisioterapeuta_id -> perfis.telefone). Se não der para
//   saber quem é a fisio (solicitação sem paciente vinculado ou perfil
//   sem telefone), avisa os números da equipe
//   (WHATSAPP_NUMEROS_EQUIPE) para o pedido não ficar sem dono.
// - Lista de espera: avisa os números da equipe.
// - Primeiro tenta texto livre (só passa se a pessoa escreveu para o
//   número da clínica nas últimas 24h). Se a Meta recusar por janela
//   fechada (erro 131047), usa o modelo utilidade aprovado
//   "aviso_solicitacao_equipe" (pt_BR). Texto exato do modelo e
//   exemplos: docs/whatsapp-aviso-solicitacao.md.
// - TRAVA DE TESTE: enquanto WHATSAPP_MODO_TESTE não for "false", só
//   envia para números em WHATSAPP_NUMEROS_TESTE; o resto fica
//   registrado como segurado_teste e nada é enviado.
// - Sem duplicar: um aviso por solicitação/lista (unique no banco),
//   reserva atômica antes de enviar e resultado guardado por
//   destinatário em "detalhes" — nova tentativa só manda para quem
//   ainda não recebeu. Falha tenta de novo com espera crescente
//   (1, 2, 4, 8... até 60 min), no máximo 8 tentativas; aviso com
//   mais de 24h expira sem enviar (não acorda ninguém com pedido
//   velho).
//
// Corpo opcional (JSON) para teste manual:
//   { "simular": true } -> só lista os avisos pendentes e quem
//                          receberia (telefone mascarado), sem enviar
//                          e sem reservar nada.
//
// Nenhum segredo fica no código: tudo vem dos Secrets da função
// (os mesmos já usados por whatsapp-webhook/whatsapp-lembrete, mais
// WHATSAPP_AVISO_SECRET).

const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
const GRAPH_API_VERSION =
  Deno.env.get("WHATSAPP_GRAPH_API_VERSION") ?? "v21.0";
const AVISO_SECRET = Deno.env.get("WHATSAPP_AVISO_SECRET") ?? "";
const MODO_TESTE =
  (Deno.env.get("WHATSAPP_MODO_TESTE") ?? "true").trim().toLowerCase() !==
    "false";
const NUMEROS_TESTE = (Deno.env.get("WHATSAPP_NUMEROS_TESTE") ?? "")
  .split(",")
  .map((n: string) => n.trim())
  .filter(Boolean);
const NUMEROS_EQUIPE = (Deno.env.get("WHATSAPP_NUMEROS_EQUIPE") ?? "")
  .split(",")
  .map((n: string) => n.trim())
  .filter(Boolean);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const MAX_TENTATIVAS = 8;
const VALIDADE_MS = 24 * 60 * 60 * 1000;

type Registro = Record<string, unknown>;

interface Destinatario {
  telefone: string;
  /** Primeiro nome de quem recebe ("equipe" para números da equipe). */
  nome: string;
}

interface ConteudoAviso {
  /** "solicitação de agendamento" ou "entrada na lista de espera". */
  tipoTexto: string;
  /** Resumo de uma linha para o parâmetro {{3}} do modelo. */
  resumo: string;
  /** Linhas do meio do texto livre (sem a saudação). */
  linhas: string[];
}

function getSupabase() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("supabase_nao_configurado");
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function comoRegistro(valor: unknown): Registro | null {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor)
    ? valor as Registro
    : null;
}

function comoTexto(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

/** Variantes BR (com/sem DDI 55, com/sem nono dígito) p/ comparar. */
function variantesTelefone(valor: string | null | undefined): Set<string> {
  const variantes = new Set<string>();
  if (!valor) return variantes;
  let digitos = somenteDigitos(valor);
  if (digitos.startsWith("00")) digitos = digitos.slice(2);
  let nacional = digitos;
  if (
    digitos.startsWith("55") &&
    (digitos.length === 12 || digitos.length === 13)
  ) {
    nacional = digitos.slice(2);
  }
  if (nacional.length !== 10 && nacional.length !== 11) {
    if (digitos) variantes.add(digitos);
    return variantes;
  }
  variantes.add(nacional);
  const ddd = nacional.slice(0, 2);
  const assinante = nacional.slice(2);
  if (assinante.length === 9 && assinante.startsWith("9")) {
    variantes.add(`${ddd}${assinante.slice(1)}`);
  } else if (assinante.length === 8) {
    variantes.add(`${ddd}9${assinante}`);
  }
  return variantes;
}

function telefonesEquivalentes(a: string, b: string): boolean {
  const va = variantesTelefone(a);
  for (const v of variantesTelefone(b)) {
    if (va.has(v)) return true;
  }
  return false;
}

/** Telefone no formato que a Meta espera: 55 + DDD + número. */
function telefoneParaMeta(valor: string): string {
  const digitos = somenteDigitos(valor);
  if (digitos.startsWith("55") && digitos.length >= 12) return digitos;
  return `55${digitos}`;
}

function telefoneValido(valor: string): boolean {
  const digitos = somenteDigitos(valor);
  return digitos.length >= 10 && digitos.length <= 13;
}

/** (35) 9 9999-9999 para mostrar no aviso; devolve o original se estranho. */
function formatarTelefone(valor: string): string {
  let digitos = somenteDigitos(valor);
  if (digitos.startsWith("55") && digitos.length >= 12) {
    digitos = digitos.slice(2);
  }
  if (digitos.length === 11) {
    return `(${digitos.slice(0, 2)}) ${digitos[2]} ${digitos.slice(3, 7)}-${
      digitos.slice(7)
    }`;
  }
  if (digitos.length === 10) {
    return `(${digitos.slice(0, 2)}) ${digitos.slice(2, 6)}-${digitos.slice(6)}`;
  }
  return valor.trim();
}

function compararTextoSeguro(a: string, b: string): boolean {
  const bytesA = new TextEncoder().encode(a);
  const bytesB = new TextEncoder().encode(b);
  let diferenca = bytesA.length ^ bytesB.length;
  const tamanho = Math.max(bytesA.length, bytesB.length);
  for (let i = 0; i < tamanho; i++) {
    diferenca |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diferenca === 0;
}

function primeiroNome(nomeCompleto: string, reserva: string): string {
  return nomeCompleto.trim().split(/\s+/)[0] || reserva;
}

function formatarParte(iso: string, opcoes: Intl.DateTimeFormatOptions): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    ...opcoes,
  }).format(data);
}

/** Parâmetro de modelo: sem quebra de linha/tab, sem vazio, com teto. */
function parametroModelo(valor: string, reserva: string): string {
  const limpo = valor
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {4,}/g, "   ")
    .trim();
  const cortado = limpo.length > 320 ? `${limpo.slice(0, 317)}...` : limpo;
  return cortado || reserva;
}

async function enviarParaMeta(
  corpo: Registro,
): Promise<{ ok: boolean; codigoMeta: number | null }> {
  try {
    const resposta = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          ...corpo,
        }),
      },
    );
    if (!resposta.ok) {
      // Só o código do erro (ex. 131047 = janela de 24h fechada);
      // nunca o corpo inteiro, que pode conter identificadores.
      const dados = comoRegistro(await resposta.json().catch(() => null));
      const erro = comoRegistro(dados?.error);
      const codigo = typeof erro?.code === "number" ? erro.code : null;
      console.error("Meta recusou o aviso de solicitação.", {
        status: resposta.status,
        codigo_meta: codigo,
      });
      return { ok: false, codigoMeta: codigo };
    }
    return { ok: true, codigoMeta: null };
  } catch {
    console.error("Falha de rede ao enviar aviso de solicitação.");
    return { ok: false, codigoMeta: null };
  }
}

/**
 * Envia para um destinatário: texto livre primeiro; se a janela de
 * 24h estiver fechada (131047), modelo utilidade aprovado.
 */
async function enviarAviso(
  destinatario: Destinatario,
  conteudo: ConteudoAviso,
): Promise<{ ok: boolean; via: string; codigoMeta: number | null }> {
  const para = telefoneParaMeta(destinatario.telefone);
  const texto = [
    `Olá, ${destinatario.nome}! Nova ${conteudo.tipoTexto} na Viver Melhor.`,
    "",
    ...conteudo.linhas,
    "",
    "Veja na tela WhatsApp do site para responder.",
  ].join("\n");

  const tentativa = await enviarParaMeta({
    to: para,
    type: "text",
    text: { preview_url: false, body: texto },
  });
  if (tentativa.ok) return { ok: true, via: "texto", codigoMeta: null };
  if (tentativa.codigoMeta !== 131047) {
    return { ok: false, via: "texto", codigoMeta: tentativa.codigoMeta };
  }

  const modelo = await enviarParaMeta({
    to: para,
    type: "template",
    template: {
      name: "aviso_solicitacao_equipe",
      language: { code: "pt_BR" },
      components: [{
        type: "body",
        parameters: [
          { type: "text", text: parametroModelo(destinatario.nome, "equipe") },
          { type: "text", text: parametroModelo(conteudo.tipoTexto, "solicitação") },
          { type: "text", text: parametroModelo(conteudo.resumo, "Veja no site.") },
        ],
      }],
    },
  });
  return { ok: modelo.ok, via: "modelo", codigoMeta: modelo.codigoMeta };
}

function destinatariosEquipe(): Destinatario[] {
  return NUMEROS_EQUIPE
    .filter(telefoneValido)
    .map((telefone) => ({ telefone, nome: "equipe" }));
}

/** Remove números repetidos (inclusive com/sem nono dígito). */
function semRepetidos(lista: Destinatario[]): Destinatario[] {
  const resultado: Destinatario[] = [];
  for (const item of lista) {
    if (
      !resultado.some((outro) =>
        telefonesEquivalentes(outro.telefone, item.telefone)
      )
    ) {
      resultado.push(item);
    }
  }
  return resultado;
}

async function montarAvisoSolicitacao(
  supabase: ReturnType<typeof getSupabase>,
  referenciaId: string,
): Promise<{ destinatarios: Destinatario[]; conteudo: ConteudoAviso } | null> {
  const { data } = await supabase
    .from("solicitacoes_agendamento")
    .select("*")
    .eq("id", referenciaId)
    .maybeSingle();
  const solicitacao = comoRegistro(data);
  if (!solicitacao) return null;

  const pacienteNome = comoTexto(solicitacao.paciente_nome).trim() ||
    "Paciente sem nome";
  const pacienteTelefone = comoTexto(solicitacao.paciente_telefone).trim();
  const dataHora = comoTexto(solicitacao.data_hora);
  const dataTexto = formatarParte(dataHora, { day: "2-digit", month: "2-digit" });
  const horaTexto = formatarParte(dataHora, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const tipoAtendimento = comoTexto(solicitacao.tipo_atendimento);
  const localTexto = tipoAtendimento === "domiciliar"
    ? "domicílio"
    : tipoAtendimento === "clinica"
    ? "clínica"
    : "local não informado";
  const horarioTexto = dataTexto && horaTexto
    ? `${dataTexto} às ${horaTexto}`
    : "horário a combinar";
  const telefoneTexto = pacienteTelefone
    ? formatarTelefone(pacienteTelefone)
    : "não informado";

  // Fisioterapeuta escolhida: fica no cadastro do paciente.
  let destinatarios: Destinatario[] = [];
  const pacienteId = comoTexto(solicitacao.paciente_id);
  if (pacienteId) {
    const { data: pacienteBruto } = await supabase
      .from("pacientes")
      .select("fisioterapeuta_id")
      .eq("id", pacienteId)
      .maybeSingle();
    const fisioId = comoTexto(comoRegistro(pacienteBruto)?.fisioterapeuta_id);
    if (fisioId) {
      const { data: perfilBruto } = await supabase
        .from("perfis")
        .select("nome_completo, telefone")
        .eq("id", fisioId)
        .maybeSingle();
      const perfil = comoRegistro(perfilBruto);
      const telefoneFisio = perfil ? comoTexto(perfil.telefone) : "";
      if (telefoneValido(telefoneFisio)) {
        destinatarios = [{
          telefone: telefoneFisio,
          nome: primeiroNome(
            perfil ? comoTexto(perfil.nome_completo) : "",
            "equipe",
          ),
        }];
      }
    }
  }
  // Sem fisio identificável: equipe recebe, para não perder o pedido.
  if (destinatarios.length === 0) destinatarios = destinatariosEquipe();

  return {
    destinatarios: semRepetidos(destinatarios),
    conteudo: {
      tipoTexto: "solicitação de agendamento",
      resumo:
        `${pacienteNome} pediu sessão em ${horarioTexto} (${localTexto}). ` +
        `WhatsApp do paciente: ${telefoneTexto}.`,
      linhas: [
        `Paciente: ${pacienteNome}`,
        `Horário pedido: ${horarioTexto}`,
        `Local: ${localTexto}`,
        `WhatsApp do paciente: ${telefoneTexto}`,
      ],
    },
  };
}

async function montarAvisoListaEspera(
  supabase: ReturnType<typeof getSupabase>,
  referenciaId: string,
): Promise<{ destinatarios: Destinatario[]; conteudo: ConteudoAviso } | null> {
  const { data } = await supabase
    .from("lista_espera")
    .select("*")
    .eq("id", referenciaId)
    .maybeSingle();
  const item = comoRegistro(data);
  if (!item) return null;

  const nome = comoTexto(item.nome).trim() || "Pessoa sem nome";
  const whatsapp = comoTexto(item.whatsapp).trim();
  const procura = comoTexto(item.procura).trim();
  const cidadeBairro = comoTexto(item.cidade_bairro).trim();
  const preferenciaBruta = comoTexto(item.preferencia_horario);
  const preferencia = preferenciaBruta === "manha"
    ? "manhã"
    : preferenciaBruta === "tarde"
    ? "tarde"
    : preferenciaBruta === "noite"
    ? "noite"
    : "qualquer horário";
  const telefoneTexto = whatsapp ? formatarTelefone(whatsapp) : "não informado";

  const linhas = [
    `Nome: ${nome}`,
    `WhatsApp: ${telefoneTexto}`,
    ...(procura ? [`Procura: ${procura}`] : []),
    `Prefere: ${preferencia}`,
    ...(cidadeBairro ? [`Cidade/bairro: ${cidadeBairro}`] : []),
  ];

  return {
    destinatarios: semRepetidos(destinatariosEquipe()),
    conteudo: {
      tipoTexto: "entrada na lista de espera",
      resumo:
        `${nome} entrou na lista de espera. WhatsApp: ${telefoneTexto}. ` +
        `Prefere: ${preferencia}.` +
        (procura ? ` Procura: ${procura}.` : ""),
      linhas,
    },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (!AVISO_SECRET) {
    console.error("WHATSAPP_AVISO_SECRET não configurado; envio recusado.");
    return Response.json({ erro: "nao_configurado" }, { status: 500 });
  }
  const segredoRecebido = req.headers.get("x-aviso-secret") ?? "";
  if (!compararTextoSeguro(segredoRecebido, AVISO_SECRET)) {
    return Response.json({ erro: "nao_autorizado" }, { status: 401 });
  }
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    return Response.json({ erro: "whatsapp_nao_configurado" }, { status: 500 });
  }

  const corpo = comoRegistro(await req.json().catch(() => null)) ?? {};
  const simular = corpo.simular === true;
  const supabase = getSupabase();
  const agora = new Date();
  const agoraIso = agora.toISOString();

  // Destrava aviso preso em "enviando" (função caiu no meio) e
  // expira aviso velho demais, para não avisar pedido antigo.
  if (!simular) {
    const presoAntes = new Date(agora.getTime() - 15 * 60 * 1000).toISOString();
    await supabase
      .from("whatsapp_avisos_solicitacao")
      .update({ status: "pendente", atualizado_em: agoraIso })
      .eq("status", "enviando")
      .lt("atualizado_em", presoAntes);
    const velhoAntes = new Date(agora.getTime() - VALIDADE_MS).toISOString();
    await supabase
      .from("whatsapp_avisos_solicitacao")
      .update({
        status: "expirado",
        ultimo_erro: "mais_de_24h_sem_enviar",
        atualizado_em: agoraIso,
      })
      .in("status", ["pendente", "falhou"])
      .lt("criado_em", velhoAntes);
  }

  const { data: avisosBrutos, error: erroBusca } = await supabase
    .from("whatsapp_avisos_solicitacao")
    .select("*")
    .in("status", ["pendente", "falhou"])
    .lt("tentativas", MAX_TENTATIVAS)
    .order("criado_em", { ascending: true })
    .limit(50);

  if (erroBusca) {
    console.error("Falha ao buscar fila de avisos.", {
      codigo: erroBusca.code ?? "desconhecido",
    });
    return Response.json({ erro: "falha_busca" }, { status: 500 });
  }

  const relatorio: Array<Record<string, unknown>> = [];

  for (const bruto of avisosBrutos ?? []) {
    const aviso = comoRegistro(bruto);
    if (!aviso) continue;
    const avisoId = comoTexto(aviso.id);
    const tipo = comoTexto(aviso.tipo);
    const referenciaId = comoTexto(aviso.referencia_id);
    const tentativas = typeof aviso.tentativas === "number"
      ? aviso.tentativas
      : 0;
    const detalhes: Registro = { ...(comoRegistro(aviso.detalhes) ?? {}) };

    // Espera crescente entre tentativas (vale só para envio real;
    // a simulação lista tudo que está na fila).
    const proximaTentativa = comoTexto(aviso.proxima_tentativa_em);
    if (
      !simular && proximaTentativa &&
      new Date(proximaTentativa).getTime() > agora.getTime()
    ) {
      continue;
    }

    const montado = tipo === "lista_espera"
      ? await montarAvisoListaEspera(supabase, referenciaId)
      : await montarAvisoSolicitacao(supabase, referenciaId);

    if (simular) {
      relatorio.push({
        aviso_id: avisoId,
        tipo,
        resultado: montado ? "simulado" : "referencia_apagada",
        destinatarios: (montado?.destinatarios ?? []).map((d) => {
          const digitos = telefoneParaMeta(d.telefone);
          return `...${digitos.slice(-4)}`;
        }),
      });
      continue;
    }

    // Reserva atômica: se outra execução pegou antes, pula.
    const { data: reservado } = await supabase
      .from("whatsapp_avisos_solicitacao")
      .update({
        status: "enviando",
        tentativas: tentativas + 1,
        atualizado_em: agoraIso,
      })
      .eq("id", avisoId)
      .in("status", ["pendente", "falhou"])
      .select("id");
    if (!reservado || reservado.length === 0) {
      relatorio.push({ aviso_id: avisoId, tipo, resultado: "ja_reservado" });
      continue;
    }

    if (!montado) {
      await supabase
        .from("whatsapp_avisos_solicitacao")
        .update({
          status: "expirado",
          ultimo_erro: "referencia_apagada",
          atualizado_em: new Date().toISOString(),
        })
        .eq("id", avisoId);
      relatorio.push({ aviso_id: avisoId, tipo, resultado: "expirado" });
      continue;
    }

    let enviados = 0;
    let segurados = 0;
    let falhas = 0;
    let ultimoErro = "";

    if (montado.destinatarios.length === 0) {
      falhas = 1;
      ultimoErro = "sem_destinatario";
    }

    for (const destinatario of montado.destinatarios) {
      const chave = telefoneParaMeta(destinatario.telefone);
      const anterior = comoRegistro(detalhes[chave]);
      if (anterior && comoTexto(anterior.status) === "enviado") {
        enviados++;
        continue;
      }
      if (
        MODO_TESTE &&
        !NUMEROS_TESTE.some((n: string) =>
          telefonesEquivalentes(destinatario.telefone, n)
        )
      ) {
        segurados++;
        detalhes[chave] = {
          status: "segurado_teste",
          em: new Date().toISOString(),
        };
        continue;
      }
      const resultado = await enviarAviso(destinatario, montado.conteudo);
      if (resultado.ok) {
        enviados++;
        detalhes[chave] = {
          status: "enviado",
          via: resultado.via,
          em: new Date().toISOString(),
        };
      } else {
        falhas++;
        ultimoErro = resultado.codigoMeta
          ? `meta_${resultado.codigoMeta}`
          : "falha_envio";
        detalhes[chave] = {
          status: "falhou",
          via: resultado.via,
          codigo_meta: resultado.codigoMeta,
          em: new Date().toISOString(),
        };
      }
    }

    const fimIso = new Date().toISOString();
    if (falhas === 0 && enviados > 0) {
      await supabase
        .from("whatsapp_avisos_solicitacao")
        .update({
          status: "enviado",
          detalhes,
          ultimo_erro: null,
          proxima_tentativa_em: null,
          enviado_em: fimIso,
          atualizado_em: fimIso,
        })
        .eq("id", avisoId);
      relatorio.push({ aviso_id: avisoId, tipo, resultado: "enviado", enviados, segurados });
    } else if (falhas === 0 && segurados > 0) {
      await supabase
        .from("whatsapp_avisos_solicitacao")
        .update({
          status: "segurado_teste",
          detalhes,
          ultimo_erro: null,
          proxima_tentativa_em: null,
          atualizado_em: fimIso,
        })
        .eq("id", avisoId);
      relatorio.push({ aviso_id: avisoId, tipo, resultado: "segurado_teste", segurados });
    } else {
      // Nova tentativa com espera crescente; quem já recebeu não
      // recebe de novo (detalhes guarda o resultado por número).
      const esperaMin = Math.min(2 ** tentativas, 60);
      const proxima = new Date(Date.now() + esperaMin * 60 * 1000)
        .toISOString();
      await supabase
        .from("whatsapp_avisos_solicitacao")
        .update({
          status: "falhou",
          detalhes,
          ultimo_erro: ultimoErro || "falha_envio",
          proxima_tentativa_em: proxima,
          atualizado_em: fimIso,
        })
        .eq("id", avisoId);
      relatorio.push({
        aviso_id: avisoId,
        tipo,
        resultado: "falhou",
        enviados,
        segurados,
        falhas,
        erro: ultimoErro || "falha_envio",
      });
    }
  }

  return Response.json({
    modo_teste: MODO_TESTE,
    simulacao: simular,
    total: relatorio.length,
    relatorio,
  });
});

/* =========================================================
   VOYA PARK INTELLIGENCE v23.0.0 — "Sua Experiência Voya"
   Compilação curada dos 7 parques de Orlando (5–6 perguntas rápidas):
   - Magic Kingdom (6) · EPCOT (6) · Hollywood Studios (5) · Animal Kingdom (5)
   - Universal Studios Florida (5) · Islands of Adventure (6) · Epic Universe (6)
   - Cartões coloridos, avanço automático, 30–45s por parque
   - Modelo multidimensional (score 0..1 + confiança + afinidades + carryover)
   - Persistência instantânea em localStorage + sincronização no Firestore
   ========================================================= */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function haptic(ms = 12) {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(ms);
  } catch {}
}

export function detectOrlandoParkId(parkName = "") {
  const s = String(parkName || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (!s) return null;
  if (/magic kingdom|\bmk\b/.test(s)) return "mk";
  if (/epcot|\bepc\b/.test(s)) return "epc";
  if (/hollywood studios|\bdhs\b|\bhs\b/.test(s)) return "hs";
  if (/animal kingdom|\bdak\b|\bak\b/.test(s)) return "ak";
  if (/epic universe|\bepic\b/.test(s)) return "epic";
  if (/islands of adventure|\bioa\b/.test(s)) return "ioa";
  if (/universal studios|\busf\b/.test(s)) return "usf";
  return null;
}

const PAL = {
  indigo:  "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)",
  emerald: "linear-gradient(135deg, #059669 0%, #0d9488 100%)",
  amber:   "linear-gradient(135deg, #d97706 0%, #ea580c 100%)",
  sky:     "linear-gradient(135deg, #0284c7 0%, #2563eb 100%)",
  rose:    "linear-gradient(135deg, #db2777 0%, #9333ea 100%)",
  teal:    "linear-gradient(135deg, #0f766e 0%, #0284c7 100%)",
  violet:  "linear-gradient(135deg, #6d28d9 0%, #4338ca 100%)",
  coral:   "linear-gradient(135deg, #e11d48 0%, #f97316 100%)",
  slate:   "linear-gradient(135deg, #334155 0%, #1e293b 100%)",
  forest:  "linear-gradient(135deg, #15803d 0%, #0f766e 100%)",
  gold:    "linear-gradient(135deg, #b45309 0%, #ca8a04 100%)",
  crimson: "linear-gradient(135deg, #991b1b 0%, #7c2d12 100%)",
};

export const PARK_QUIZZES = {
  mk: {
    id: "mk",
    name: "Magic Kingdom",
    resort: "disney",
    emoji: "🏰",
    accent: "#4f46e5",
    greeting: "Vamos montar um Magic Kingdom com a sua cara em menos de 40 segundos.",
    questions: [
      {
        id: "MK1",
        dim: "classic_vs_thrill",
        prompt: "Quando o castelo aparecer, o que bate mais forte?",
        A: {
          emoji: "🏰",
          title: "Clássicos & nostalgia",
          sub: "Peter Pan, Haunted Mansion, Pirates e magia clássica",
          bg: PAL.indigo,
          tag: "🏰 Clássicos",
          dims: { immersion: 0.80, thrill: 0.35 },
          aff: { classic_disney: 0.85 },
          boost: ["peter pan", "haunted mansion", "pirates", "jungle cruise", "small world"],
        },
        B: {
          emoji: "⚡",
          title: "Adrenalina & novidades",
          sub: "TRON, Space Mountain, Seven Dwarfs e Tiana's",
          bg: PAL.coral,
          tag: "⚡ Adrenalina",
          dims: { thrill: 0.85, immersion: 0.55 },
          aff: { modern_thrills: 0.85 },
          boost: ["tron", "space mountain", "seven dwarfs", "big thunder", "tiana"],
        },
      },
      {
        id: "MK2",
        dim: "wait_tolerance",
        prompt: "Diante de uma fila longa numa atração disputada (TRON ou 7 Dwarfs)...",
        A: {
          emoji: "🎯",
          title: "Encaro pelos destaques",
          sub: "Prefiro esperar mais para não perder os grandes sucessos",
          bg: PAL.violet,
          tag: "🎯 Top Destaques",
          dims: { pace: 0.72 },
          hints: { maxWait: 105 },
        },
        B: {
          emoji: "🌊",
          title: "Prefiro o dia fluindo",
          sub: "Troco uma fila gigante por 2 ou 3 atrações mais rápidas",
          bg: PAL.teal,
          tag: "🌊 Dia Fluido",
          dims: { pace: 0.65, exploration: 0.65 },
          hints: { maxWait: 55 },
        },
      },
      {
        id: "MK3",
        dim: "characters_parade",
        prompt: "Encontros com personagens e parada da tarde são...",
        A: {
          emoji: "✨",
          title: "Essenciais no roteiro",
          sub: "Quero encaixar personagens e ver o desfile com calma",
          bg: PAL.rose,
          tag: "✨ Personagens",
          dims: { entertainment: 0.82 },
          aff: { characters: 0.85 },
        },
        B: {
          emoji: "🎢",
          title: "Janela para filas menores",
          sub: "Uso o horário da parada para encarar atrações disputadas",
          bg: PAL.sky,
          tag: "🎢 Contrafluxo",
          dims: { pace: 0.80, entertainment: 0.35 },
        },
      },
      {
        id: "MK4",
        dim: "dining_style",
        prompt: "Na hora de comer no Magic Kingdom, o que combina mais?",
        A: {
          emoji: "🍽️",
          title: "Pausa sentada & temática",
          sub: "Restaurante com serviço de mesa e descanso no ar-condicionado",
          bg: PAL.amber,
          tag: "🍽️ Mesa Temática",
          dims: { dining: 0.82, pace: 0.35 },
          hints: { diningStyle: "table" },
        },
        B: {
          emoji: "🍔",
          title: "Prático & rápido",
          sub: "Mobile Order e snacks icônicos para voltar logo à ação",
          bg: PAL.emerald,
          tag: "🍔 Mobile Order",
          dims: { dining: 0.40, pace: 0.78 },
          hints: { diningStyle: "quick" },
        },
      },
      {
        id: "MK5",
        dim: "exploration_pace",
        prompt: "Entre uma atração e outra, qual é o seu ritmo?",
        A: {
          emoji: "🚀",
          title: "Direto ao ponto",
          sub: "Aproveitar do primeiro ao último minuto com foco nas atrações",
          bg: PAL.sky,
          tag: "🚀 Ritmo Forte",
          dims: { pace: 0.85, exploration: 0.35 },
          hints: { paceMode: "intense" },
        },
        B: {
          emoji: "📸",
          title: "Explorar com respiro",
          sub: "Curtir lojas, fotos no castelo, detalhes e pausas sem pressa",
          bg: PAL.forest,
          tag: "📸 Sem Pressa",
          dims: { exploration: 0.85, pace: 0.30 },
          hints: { paceMode: "relaxed" },
          boost: ["peoplemover", "railroad", "philharmagic"],
        },
      },
      {
        id: "MK6",
        dim: "night_strategy",
        prompt: "Qual encerramento faz o dia valer mais a pena?",
        A: {
          emoji: "🎆",
          title: "Fogos no castelo",
          sub: "Garantir um ótimo lugar para Happily Ever After e desfile noturno",
          bg: PAL.indigo,
          tag: "🎆 Fogos",
          dims: { entertainment: 0.88 },
          hints: { nightStrategy: "show" },
        },
        B: {
          emoji: "🌙",
          title: "Última hora nas filas",
          sub: "Aproveitar filas caindo enquanto o público assiste aos fogos",
          bg: PAL.slate,
          tag: "🌙 Filas à Noite",
          dims: { pace: 0.85, entertainment: 0.35 },
          hints: { nightStrategy: "rides" },
        },
      },
    ],
  },

  epc: {
    id: "epc",
    name: "EPCOT",
    resort: "disney",
    emoji: "🌍",
    accent: "#0284c7",
    greeting: "O EPCOT tem duas almas incríveis. Vamos equilibrar a sua em 6 toques.",
    questions: [
      {
        id: "EP1",
        dim: "world_vs_rides",
        prompt: "O que mais puxa você no EPCOT hoje?",
        A: {
          emoji: "🌍",
          title: "Volta ao mundo",
          sub: "Explorar os pavilhões dos países, culturas, lojas e sabores",
          bg: PAL.teal,
          tag: "🌍 World Showcase",
          dims: { exploration: 0.88, dining: 0.78 },
          aff: { world_showcase: 0.90 },
          boost: ["world showcase"],
        },
        B: {
          emoji: "🚀",
          title: "Grandes atrações",
          sub: "Cosmic Rewind, Test Track, Soarin', Remy e Frozen",
          bg: PAL.indigo,
          tag: "🚀 Atrações",
          dims: { pace: 0.78, thrill: 0.70 },
          aff: { epcot_rides: 0.88 },
          boost: ["guardians", "cosmic rewind", "test track", "soarin", "remy", "frozen"],
        },
      },
      {
        id: "EP2",
        dim: "thrill_intensity",
        prompt: "Como você encara Cosmic Rewind, Test Track e Mission: SPACE?",
        A: {
          emoji: "🔥",
          title: "Prioridade máxima!",
          sub: "Quero a emoção completa nas atrações mais rápidas",
          bg: PAL.coral,
          tag: "🔥 Cosmic Rewind",
          dims: { thrill: 0.88 },
          boost: ["guardians", "cosmic rewind", "test track", "mission"],
        },
        B: {
          emoji: "🌿",
          title: "Emoção sem exagero",
          sub: "Prefiro passeios cênicos, suaves e sem solavancos fortes",
          bg: PAL.emerald,
          tag: "🌿 Suave & Cênico",
          dims: { thrill: 0.25, immersion: 0.75 },
          hints: { avoidThrill: true },
          boost: ["soarin", "spaceship earth", "living with the land", "remy", "frozen"],
          deprioritize: ["mission: space", "cosmic rewind"],
        },
      },
      {
        id: "EP3",
        dim: "dining_format",
        prompt: "Comer ao redor da lagoa, para você, é...",
        A: {
          emoji: "🍷",
          title: "Degustar vários países",
          sub: "Petiscos, doces e bebidas nos quiosques e festivais",
          bg: PAL.rose,
          tag: "🍷 Degustação",
          dims: { dining: 0.90, exploration: 0.80 },
          hints: { diningStyle: "grazing" },
        },
        B: {
          emoji: "🍝",
          title: "Uma refeição sentada",
          sub: "Escolher um bom restaurante temático para sentar com calma",
          bg: PAL.amber,
          tag: "🍝 Restaurante",
          dims: { dining: 0.75, pace: 0.45 },
          hints: { diningStyle: "table" },
        },
      },
      {
        id: "EP4",
        dim: "science_vs_stories",
        prompt: "Nas atrações mais tranquilas, o que te encanta mais?",
        A: {
          emoji: "🔭",
          title: "Ciência, futuro & natureza",
          sub: "Spaceship Earth, Living with the Land e Journey of Water",
          bg: PAL.sky,
          tag: "🔭 Ciência & Futuro",
          dims: { exploration: 0.78 },
          aff: { science_nature: 0.85 },
          boost: ["spaceship earth", "living with the land", "journey of water", "seas"],
        },
        B: {
          emoji: "❄️",
          title: "Histórias & personagens",
          sub: "Remy's Ratatouille, Frozen Ever After e Nemo",
          bg: PAL.violet,
          tag: "❄️ Histórias Disney",
          dims: { immersion: 0.82 },
          aff: { disney_ip: 0.85 },
          boost: ["remy", "frozen", "nemo"],
        },
      },
      {
        id: "EP5",
        dim: "energy_pacing",
        prompt: "O EPCOT exige boas caminhadas. Como prefere dosar sua energia?",
        A: {
          emoji: "🧭",
          title: "Ritmo contínuo",
          sub: "Aproveitar atrações e pavilhões sem perder o embalo",
          bg: PAL.indigo,
          tag: "🧭 Ritmo Contínuo",
          dims: { pace: 0.82 },
          hints: { paceMode: "intense" },
        },
        B: {
          emoji: "☕",
          title: "Pausas frequentes",
          sub: "Intercalar com jardins, música ao vivo e sombras",
          bg: PAL.forest,
          tag: "☕ Pausas & Jardins",
          dims: { pace: 0.30, exploration: 0.82 },
          hints: { paceMode: "relaxed" },
        },
      },
      {
        id: "EP6",
        dim: "night_epcot",
        prompt: "Para fechar a noite no EPCOT...",
        A: {
          emoji: "✨",
          title: "Show Luminous na lagoa",
          sub: "Garantir um ótimo ponto na beira da água para assistir",
          bg: PAL.rose,
          tag: "✨ Luminous",
          dims: { entertainment: 0.86 },
          hints: { nightStrategy: "show" },
        },
        B: {
          emoji: "🎢",
          title: "Última fila concorrida",
          sub: "Usar a última hora para Remy, Frozen ou Cosmic Rewind",
          bg: PAL.slate,
          tag: "🎢 Última Fila",
          dims: { pace: 0.82, entertainment: 0.35 },
          hints: { nightStrategy: "rides" },
        },
      },
    ],
  },

  hs: {
    id: "hs",
    name: "Hollywood Studios",
    resort: "disney",
    emoji: "🎬",
    accent: "#b91c1c",
    greeting: "Cinema, Star Wars e grandes shows. 5 escolhas rápidas para montar sua abertura.",
    questions: [
      {
        id: "HS1",
        dim: "franchise_opening",
        prompt: "Onde você gostaria de passar a primeira hora do dia?",
        A: {
          emoji: "🌌",
          title: "Star Wars: Galaxy's Edge",
          sub: "Rise of the Resistance e Millennium Falcon logo cedo",
          bg: PAL.slate,
          tag: "🌌 Star Wars",
          dims: { immersion: 0.88 },
          aff: { star_wars: 0.92 },
          boost: ["rise of the resistance", "millennium falcon", "smugglers", "star wars"],
        },
        B: {
          emoji: "🤠",
          title: "Toy Story & Hollywood",
          sub: "Slinky Dog Dash, Toy Story Mania! e Runaway Railway",
          bg: PAL.amber,
          tag: "🤠 Toy Story",
          dims: { interactivity: 0.78, immersion: 0.72 },
          aff: { toy_story: 0.90 },
          boost: ["slinky", "toy story", "runaway railway"],
        },
      },
      {
        id: "HS2",
        dim: "vertical_thrill",
        prompt: "Queda livre na Tower of Terror e Rock 'n' Roller Coaster (Muppets)...",
        A: {
          emoji: "⚡",
          title: "Estão na minha lista!",
          sub: "Quero as maiores doses de adrenalina da Sunset Blvd",
          bg: PAL.coral,
          tag: "⚡ Sunset Radical",
          dims: { thrill: 0.90 },
          boost: ["tower of terror", "rock", "coaster"],
        },
        B: {
          emoji: "🎬",
          title: "Prefiro passar",
          sub: "Foco em aventuras cinematográficas sem quedas radicais",
          bg: PAL.teal,
          tag: "🎬 Sem Quedas",
          dims: { thrill: 0.25 },
          hints: { avoidThrill: true },
          boost: ["runaway railway", "toy story mania", "rise of the resistance"],
          deprioritize: ["tower of terror", "rock 'n' roller"],
        },
      },
      {
        id: "HS3",
        dim: "batuu_immersion",
        prompt: "Em áreas ultra detalhadas como Batuu (Star Wars), você prefere...",
        A: {
          emoji: "🛸",
          title: "Viver o universo",
          sub: "Explorar cantina, lojas, personagens e detalhes com calma",
          bg: PAL.indigo,
          tag: "🛸 Imersão Batuu",
          dims: { exploration: 0.86, immersion: 0.90 },
          hints: { paceMode: "relaxed" },
        },
        B: {
          emoji: "🎯",
          title: "Atrações e seguir",
          sub: "Fazer as atrações principais e otimizar o resto do parque",
          bg: PAL.sky,
          tag: "🎯 Objetivo",
          dims: { pace: 0.85, exploration: 0.35 },
          hints: { paceMode: "intense" },
        },
      },
      {
        id: "HS4",
        dim: "day_shows",
        prompt: "Grandes shows ao vivo (Indiana Jones, musicais e vilões)...",
        A: {
          emoji: "🎭",
          title: "Quero encaixar os melhores",
          sub: "Adoro palco ao vivo e pausas estratégicas no ar-condicionado",
          bg: PAL.rose,
          tag: "🎭 Shows ao Vivo",
          dims: { entertainment: 0.85 },
          hints: { preferIndoorShows: true },
        },
        B: {
          emoji: "🎢",
          title: "Foco nas atrações",
          sub: "Deixo shows só para chuva forte ou se sobrar tempo",
          bg: PAL.emerald,
          tag: "🎢 Só Atrações",
          dims: { pace: 0.82, entertainment: 0.30 },
        },
      },
      {
        id: "HS5",
        dim: "fantasmic",
        prompt: "O Fantasmic! pede chegar ~45–60 min antes. Vale para você?",
        A: {
          emoji: "🌟",
          title: "Sim, é imperdível!",
          sub: "Quero reservar lugar para fechar o dia com esse espetáculo",
          bg: PAL.violet,
          tag: "🌟 Fantasmic!",
          dims: { entertainment: 0.90 },
          hints: { nightStrategy: "show" },
          boost: ["fantasmic"],
        },
        B: {
          emoji: "🌙",
          title: "Prefiro filas noturnas",
          sub: "Usar o fim da noite para repetir atrações concorridas",
          bg: PAL.slate,
          tag: "🌙 Repetir Filas",
          dims: { pace: 0.85, entertainment: 0.30 },
          hints: { nightStrategy: "rides" },
          deprioritize: ["fantasmic"],
        },
      },
    ],
  },

  ak: {
    id: "ak",
    name: "Animal Kingdom",
    resort: "disney",
    emoji: "🦁",
    accent: "#15803d",
    greeting: "Natureza, Pandora e aventura. 5 escolhas rápidas para desenhar o seu ritmo.",
    questions: [
      {
        id: "AK1",
        dim: "animals_vs_headliners",
        prompt: "O que faz o Animal Kingdom valer mais a pena para você?",
        A: {
          emoji: "🦁",
          title: "Animais & natureza",
          sub: "Safári logo cedo, trilhas com calma e observação de perto",
          bg: PAL.forest,
          tag: "🦁 Safári & Trilhas",
          dims: { exploration: 0.88, immersion: 0.78 },
          aff: { animals: 0.92 },
          boost: ["kilimanjaro", "safari", "trilha", "gorilla", "maharajah"],
        },
        B: {
          emoji: "🏔️",
          title: "Pandora & grandes atrações",
          sub: "Avatar Flight of Passage e Expedition Everest como prioridade",
          bg: PAL.indigo,
          tag: "🏔️ Pandora & Everest",
          dims: { thrill: 0.80, immersion: 0.85 },
          aff: { pandora: 0.92 },
          boost: ["flight of passage", "avatar", "everest", "pandora"],
        },
      },
      {
        id: "AK2",
        dim: "ak_intensity",
        prompt: "Flight of Passage (voo 3D intenso) e Expedition Everest (ré no escuro)...",
        A: {
          emoji: "🚀",
          title: "Bora encarar!",
          sub: "São experiências imperdíveis no meu dia",
          bg: PAL.coral,
          tag: "🚀 Alta Emoção",
          dims: { thrill: 0.88, simulatorTolerance: 0.82 },
          boost: ["flight of passage", "everest"],
        },
        B: {
          emoji: "🌿",
          title: "Prefiro passeios suaves",
          sub: "Na'vi River Journey, safári, trilhas e clima contemplativo",
          bg: PAL.teal,
          tag: "🌿 Contemplativo",
          dims: { thrill: 0.22, immersion: 0.80 },
          hints: { avoidThrill: true },
          boost: ["na'vi", "kilimanjaro", "zootopia", "trilha"],
          deprioritize: ["everest", "flight of passage"],
        },
      },
      {
        id: "AK3",
        dim: "ak_shows",
        prompt: "Musicais estilo Broadway (Rei Leão, Procurando Nemo) e Zootopia...",
        A: {
          emoji: "🎶",
          title: "Quero incluir no dia",
          sub: "São produções incríveis e ótimas pausas no ar-condicionado",
          bg: PAL.amber,
          tag: "🎶 Musicais",
          dims: { entertainment: 0.88 },
          hints: { preferIndoorShows: true },
          boost: ["lion king", "rei leao", "nemo", "zootopia"],
        },
        B: {
          emoji: "🧭",
          title: "Só se sobrar tempo",
          sub: "Prefiro manter o foco ao ar livre, trilhas e atrações",
          bg: PAL.sky,
          tag: "🧭 Ao Ar Livre",
          dims: { pace: 0.78, entertainment: 0.30 },
        },
      },
      {
        id: "AK4",
        dim: "water_soak",
        prompt: "No calor da Flórida, sair bem molhado na Kali River Rapids...",
        A: {
          emoji: "💦",
          title: "Faz parte da diversão",
          sub: "Topo na hora, especialmente no pico do calor",
          bg: PAL.sky,
          tag: "💦 Topo Molhar",
          dims: { waterTolerance: 0.90 },
          hints: { avoidWet: false },
          boost: ["kali river"],
        },
        B: {
          emoji: "👟",
          title: "Prefiro ficar seco",
          sub: "Melhor evitar roupas molhadas pelo resto do passeio",
          bg: PAL.slate,
          tag: "👟 Ficar Seco",
          dims: { waterTolerance: 0.12 },
          hints: { avoidWet: true },
          deprioritize: ["kali river"],
        },
      },
      {
        id: "AK5",
        dim: "ak_pace",
        prompt: "Como você imagina o ritmo do seu dia aqui?",
        A: {
          emoji: "🍹",
          title: "Sem pressa até o entardecer",
          sub: "Lounges, música de rua e ver Pandora iluminada ao anoitecer",
          bg: PAL.rose,
          tag: "🍹 Dia Inteiro",
          dims: { pace: 0.28, exploration: 0.88, dining: 0.75 },
          hints: { paceMode: "relaxed" },
        },
        B: {
          emoji: "⚡",
          title: "Objetivo & enxuto",
          sub: "Cumprir os destaques em 5–6h e liberar o fim da tarde",
          bg: PAL.emerald,
          tag: "⚡ Rota Enxuta",
          dims: { pace: 0.86 },
          hints: { paceMode: "intense" },
        },
      },
    ],
  },

  usf: {
    id: "usf",
    name: "Universal Studios Florida",
    resort: "universal",
    emoji: "🎥",
    accent: "#2563eb",
    greeting: "Beco Diagonal, simuladores e ação de cinema. 5 escolhas rápidas para calibrar seu dia.",
    questions: [
      {
        id: "US1",
        dim: "diagon_alley",
        prompt: "O Beco Diagonal (Harry Potter) no seu dia é...",
        A: {
          emoji: "🪄",
          title: "Imersão completa",
          sub: "Quero 2h+ para Gringotts, becos, feitiços e sorvetes",
          bg: PAL.violet,
          tag: "🪄 Beco Diagonal",
          dims: { immersion: 0.92, exploration: 0.85 },
          aff: { harry_potter: 0.95 },
          boost: ["gringotts", "diagon", "hogwarts"],
        },
        B: {
          emoji: "🎯",
          title: "Passagem objetiva",
          sub: "Fazer Gringotts, ver o dragão e seguir pelo resto do parque",
          bg: PAL.sky,
          tag: "🎯 Parque Todo",
          dims: { pace: 0.80, exploration: 0.40 },
          aff: { harry_potter: 0.50 },
        },
      },
      {
        id: "US2",
        dim: "simulators_3d",
        prompt: "Este parque tem muitos simuladores 3D com telas (Transformers, Minions, Simpsons)...",
        A: {
          emoji: "🕶️",
          title: "Adoro simuladores!",
          sub: "Curto ação rápida e efeitos 3D sem nenhum desconforto",
          bg: PAL.indigo,
          tag: "🕶️ Simuladores OK",
          dims: { simulatorTolerance: 0.90 },
          boost: ["transformers", "simpsons", "minion"],
        },
        B: {
          emoji: "🎞️",
          title: "Prefiro dosar telas",
          sub: "Priorizar cenários físicos (E.T., Múmia, MIB) e intercalar",
          bg: PAL.emerald,
          tag: "🎞️ Cenários Físicos",
          dims: { simulatorTolerance: 0.22 },
          boost: ["e.t.", "mummy", "men in black", "bourne"],
          deprioritize: ["simpsons", "transformers", "jimmy fallon"],
        },
      },
      {
        id: "US3",
        dim: "usf_tone",
        prompt: "Qual clima combina mais com o seu dia aqui?",
        A: {
          emoji: "🔥",
          title: "Ação intensa no escuro",
          sub: "Revenge of the Mummy, Gringotts e adrenalina de cinema",
          bg: PAL.coral,
          tag: "🔥 Ação & Múmia",
          dims: { thrill: 0.84 },
          boost: ["mummy", "gringotts", "transformers"],
        },
        B: {
          emoji: "🎈",
          title: "Leveza, humor & nostalgia",
          sub: "E.T., Men in Black, Minions e DreamWorks Land",
          bg: PAL.amber,
          tag: "🎈 Leve & Divertido",
          dims: { thrill: 0.30, interactivity: 0.78 },
          hints: { avoidThrill: true },
          boost: ["e.t.", "men in black", "minion", "dreamworks"],
          deprioritize: ["mummy"],
        },
      },
      {
        id: "US4",
        dim: "usf_shows",
        prompt: "Shows como The Bourne Stuntacular e Horror Make-Up Show...",
        A: {
          emoji: "🎭",
          title: "Quero encaixar!",
          sub: "Altíssimo nível técnico e ótimas pausas no ar-condicionado",
          bg: PAL.rose,
          tag: "🎭 Bourne & Shows",
          dims: { entertainment: 0.86 },
          hints: { preferIndoorShows: true },
          boost: ["bourne", "horror"],
        },
        B: {
          emoji: "🎢",
          title: "Foco nas atrações",
          sub: "Deixo shows apenas como plano B em caso de chuva ou calor",
          bg: PAL.teal,
          tag: "🎢 Foco Atrações",
          dims: { pace: 0.82, entertainment: 0.30 },
        },
      },
      {
        id: "US5",
        dim: "usf_evening",
        prompt: "Na reta final do dia, o que te anima mais?",
        A: {
          emoji: "🎆",
          title: "Parada & CineSational",
          sub: "Curtir o desfile de filmes e o espetáculo noturno na lagoa",
          bg: PAL.indigo,
          tag: "🎆 CineSational",
          dims: { entertainment: 0.86 },
          hints: { nightStrategy: "show" },
        },
        B: {
          emoji: "🔁",
          title: "Repetir favoritas",
          sub: "Usar a última hora para voltar em Múmia ou Gringotts",
          bg: PAL.slate,
          tag: "🔁 Repetir Favoritas",
          dims: { pace: 0.84, entertainment: 0.32 },
          hints: { nightStrategy: "rides" },
        },
      },
    ],
  },

  ioa: {
    id: "ioa",
    name: "Islands of Adventure",
    resort: "universal",
    emoji: "🦖",
    accent: "#059669",
    greeting: "As maiores montanhas-russas, Hogwarts e água pra valer. 6 escolhas rápidas!",
    questions: [
      {
        id: "IO1",
        dim: "extreme_thrill",
        prompt: "O IOA tem as montanhas-russas mais radicais de Orlando. Qual é o seu perfil?",
        A: {
          emoji: "🎢",
          title: "Adrenalina máxima!",
          sub: "VelociCoaster, Hulk e Doctor Doom são prioridade total",
          bg: PAL.coral,
          tag: "🎢 Radicais Top",
          dims: { thrill: 0.96 },
          boost: ["velocicoaster", "hulk", "hagrid", "doom"],
        },
        B: {
          emoji: "🏍️",
          title: "Emoção com história",
          sub: "Sem inversões extremas: Hagrid's, Spider-Man e Jurassic",
          bg: PAL.teal,
          tag: "🏍️ Emoção Narrativa",
          dims: { thrill: 0.42, immersion: 0.82 },
          hints: { avoidThrill: true },
          boost: ["hagrid", "spider-man", "kong", "seuss"],
          deprioritize: ["velocicoaster", "hulk", "doom"],
        },
      },
      {
        id: "IO2",
        dim: "water_soak",
        prompt: "Popeye e Dudley Do-Right encharcam da cabeça aos pés. Qual é a sua regra?",
        A: {
          emoji: "🌊",
          title: "Topo encharcar!",
          sub: "Agrupar as aquáticas no pico do sol faz parte da diversão",
          bg: PAL.sky,
          tag: "🌊 Aquáticas OK",
          dims: { waterTolerance: 0.94 },
          hints: { avoidWet: false },
          boost: ["river adventure", "popeye", "dudley"],
        },
        B: {
          emoji: "🧥",
          title: "Prefiro ficar seco",
          sub: "Evitar passar o resto do dia molhado no parque",
          bg: PAL.slate,
          tag: "🧥 Ficar Seco",
          dims: { waterTolerance: 0.10 },
          hints: { avoidWet: true },
          deprioritize: ["popeye", "dudley", "river adventure"],
        },
      },
      {
        id: "IO3",
        dim: "ioa_universe",
        carryoverFrom: "harry_potter",
        prompt: "Se pudesse dedicar mais atenção a um universo do parque...",
        A: {
          emoji: "🏰",
          title: "Hogsmeade & Hogwarts",
          sub: "Hagrid's, Castelo, cerveja amanteigada e detalhes mágicos",
          bg: PAL.violet,
          tag: "🏰 Hogsmeade",
          dims: { immersion: 0.90 },
          aff: { harry_potter: 0.94 },
          boost: ["hagrid", "forbidden journey", "hogwarts", "hippogriff"],
        },
        B: {
          emoji: "🦖",
          title: "Marvel & Jurassic",
          sub: "Super-heróis, dinossauros, VelociCoaster e Kong",
          bg: PAL.forest,
          tag: "🦖 Marvel & Jurassic",
          dims: { thrill: 0.80 },
          aff: { marvel_jurassic: 0.90 },
          boost: ["velocicoaster", "spider-man", "hulk", "jurassic", "kong"],
        },
      },
      {
        id: "IO4",
        dim: "motion_3d",
        prompt: "Atrações que misturam movimento brusco e 3D (Forbidden Journey, Spider-Man)...",
        A: {
          emoji: "✨",
          title: "Sem problema algum",
          sub: "Adoro esse tipo de imersão dinâmica",
          bg: PAL.indigo,
          tag: "✨ 3D Dinâmico OK",
          dims: { simulatorTolerance: 0.90 },
          boost: ["forbidden journey", "spider-man"],
        },
        B: {
          emoji: "🌤️",
          title: "Prefiro maneirar",
          sub: "Intercalar sempre com passeios ao ar livre ou de trilho puro",
          bg: PAL.emerald,
          tag: "🌤️ Ar Livre & Trilho",
          dims: { simulatorTolerance: 0.22 },
          deprioritize: ["forbidden journey"],
        },
      },
      {
        id: "IO5",
        dim: "island_pace",
        prompt: "O parque é um círculo de ilhas temáticas. Como prefere circular?",
        A: {
          emoji: "🎯",
          title: "Foco nas filas principais",
          sub: "Estratégia ágil para vencer Hagrid's e VelociCoaster",
          bg: PAL.amber,
          tag: "🎯 Vencer Filas",
          dims: { pace: 0.86, exploration: 0.35 },
          hints: { paceMode: "intense" },
        },
        B: {
          emoji: "📸",
          title: "Curtir cada ilha",
          sub: "Tempo para fotos, Seuss Landing, lojinhas e mirantes",
          bg: PAL.rose,
          tag: "📸 Volta Completa",
          dims: { exploration: 0.88, pace: 0.38 },
          hints: { paceMode: "relaxed" },
          boost: ["seuss"],
        },
      },
      {
        id: "IO6",
        dim: "ioa_dining",
        prompt: "Em um parque tão intenso, como prefere recarregar as baterias?",
        A: {
          emoji: "🍽️",
          title: "Restaurante sentado",
          sub: "Pausa confortável no Mythos ou Three Broomsticks",
          bg: PAL.gold,
          tag: "🍽️ Mythos / Mesa",
          dims: { dining: 0.84, pace: 0.38 },
          hints: { diningStyle: "table" },
        },
        B: {
          emoji: "🥪",
          title: "Lanche rápido",
          sub: "Balcão prático para não perder o ritmo das atrações",
          bg: PAL.teal,
          tag: "🥪 Recarga Rápida",
          dims: { dining: 0.40, pace: 0.80 },
          hints: { diningStyle: "quick" },
        },
      },
    ],
  },

  epic: {
    id: "epic",
    name: "Epic Universe",
    resort: "universal",
    emoji: "🌌",
    accent: "#7c3aed",
    greeting: "Cinco mundos inéditos esperam por você. Vamos priorizar seus portais em 6 toques!",
    questions: [
      {
        id: "EU1",
        dim: "portal_pair_1",
        prompt: "Qual destes dois portais dá mais vontade de atravessar primeiro?",
        A: {
          emoji: "🍄",
          title: "Super Nintendo World",
          sub: "Mario Kart, Donkey Kong e mundo vibrante de jogos",
          bg: PAL.coral,
          tag: "🍄 Nintendo",
          dims: { interactivity: 0.82 },
          aff: { nintendo: 0.92 },
          boost: ["mario kart", "mine-cart", "donkey kong", "yoshi", "nintendo"],
        },
        B: {
          emoji: "🪄",
          title: "Ministry of Magic",
          sub: "Paris bruxa e Battle at the Ministry (Harry Potter)",
          bg: PAL.violet,
          tag: "🪄 Ministry of Magic",
          dims: { immersion: 0.90 },
          aff: { harry_potter: 0.92, ministry: 0.92 },
          boost: ["ministry", "harry potter"],
        },
      },
      {
        id: "EU2",
        dim: "portal_pair_2_dark",
        prompt: "E entre a Ilha de Berk e o clima sombrio de Dark Universe?",
        A: {
          emoji: "🐉",
          title: "Ilha de Berk (Dragões)",
          sub: "Aventura épica, Banguela e atmosfera luminosa",
          bg: PAL.teal,
          tag: "🐉 Ilha de Berk",
          dims: { immersion: 0.82 },
          aff: { berk: 0.90 },
          boost: ["hiccup", "berk", "dragon"],
        },
        B: {
          emoji: "🦇",
          title: "Dark Universe (Monstros)",
          sub: "Adoro clima gótico, sustos e Monsters Unchained",
          bg: PAL.crimson,
          tag: "🦇 Dark Universe",
          dims: { thrill: 0.78, immersion: 0.88 },
          aff: { dark_universe: 0.92 },
          boost: ["monsters unchained", "werewolf", "dark universe"],
        },
      },
      {
        id: "EU3",
        dim: "epic_thrill",
        prompt: "Nas maiores filas do parque, o que pesa mais para você?",
        A: {
          emoji: "⚡",
          title: "Velocidade em trilhos",
          sub: "Stardust Racers (dia/noite) e montanhas-russas rápidas",
          bg: PAL.amber,
          tag: "⚡ Stardust Racers",
          dims: { thrill: 0.92 },
          boost: ["stardust", "werewolf", "mine-cart"],
        },
        B: {
          emoji: "🎬",
          title: "Dark rides monumentais",
          sub: "Cenários ultra-imersivos de última geração e emoção moderada",
          bg: PAL.indigo,
          tag: "🎬 Dark Rides",
          dims: { immersion: 0.92, thrill: 0.45 },
          boost: ["ministry", "monsters unchained", "mario kart"],
        },
      },
      {
        id: "EU4",
        dim: "epic_interactivity",
        prompt: "Brincar nos cenários com Power-Up Band e feitiços interativos...",
        A: {
          emoji: "🎮",
          title: "Quero interagir!",
          sub: "Reservar tempo para minigames e segredos nos mundos",
          bg: PAL.emerald,
          tag: "🎮 Interativo",
          dims: { interactivity: 0.92, exploration: 0.85 },
          hints: { preferInteractive: true },
        },
        B: {
          emoji: "🎯",
          title: "Foco nas atrações",
          sub: "Ir direto às grandes atrações e curtir cenários de passagem",
          bg: PAL.sky,
          tag: "🎯 Foco Atrações",
          dims: { pace: 0.84, interactivity: 0.30 },
        },
      },
      {
        id: "EU5",
        dim: "epic_coverage",
        prompt: "Com 5 mundos novos em um único dia, o que te deixa mais satisfeito?",
        A: {
          emoji: "🗺️",
          title: "Ver todos os 5 mundos",
          sub: "Garantir as atrações âncora de cada portal",
          bg: PAL.indigo,
          tag: "🗺️ 5 Portais",
          dims: { pace: 0.84 },
          hints: { paceMode: "intense" },
        },
        B: {
          emoji: "💎",
          title: "Mergulhar nos favoritos",
          sub: "Viver 2 ou 3 mundos com calma, repetindo e explorando",
          bg: PAL.rose,
          tag: "💎 Profundidade",
          dims: { exploration: 0.90, pace: 0.35 },
          hints: { paceMode: "relaxed" },
        },
      },
      {
        id: "EU6",
        dim: "epic_extras",
        prompt: "O que você quer preservar além das filas?",
        A: {
          emoji: "🎭",
          title: "Grandes shows teatrais",
          sub: "The Untrainable Dragon (Berk) e Le Cirque Arcanus (Paris)",
          bg: PAL.violet,
          tag: "🎭 Teatro Inédito",
          dims: { entertainment: 0.88 },
          hints: { preferIndoorShows: true },
        },
        B: {
          emoji: "✨",
          title: "Celestial Park & gastronomia",
          sub: "Jardins, fontes, restaurantes autorais e luzes ao entardecer",
          bg: PAL.gold,
          tag: "✨ Celestial Park",
          dims: { dining: 0.86, exploration: 0.82 },
          hints: { diningStyle: "table" },
          boost: ["celestial park"],
        },
      },
    ],
  },
};

function profileLsKey(tripId, parkId) {
  return `voya-v231-prof-${tripId || "local"}-${parkId}`;
}

export function loadParkProfileLocal(tripId, parkId) {
  if (!parkId) return null;
  try {
    const raw = localStorage.getItem(profileLsKey(tripId, parkId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function findResortCarryover(tripId, currentParkId) {
  const out = {};
  const allPids = Object.keys(PARK_QUIZZES).filter(pid => pid !== currentParkId);
  const otherUniversal = currentParkId === "ioa" ? ["usf", "epic"] : currentParkId === "usf" ? ["ioa", "epic"] : [];
  for (const pid of otherUniversal) {
    const p = loadParkProfileLocal(tripId, pid);
    if (p?.completed && p?.affinities?.harry_potter != null) {
      out.fromParkName = PARK_QUIZZES[pid]?.name || pid;
      out.harry_potter = p.affinities.harry_potter;
      out.simulatorTolerance = p.dimensions?.simulatorTolerance?.score ?? null;
      break;
    }
  }
  for (const pid of allPids) {
    const p = loadParkProfileLocal(tripId, pid);
    if (p?.completed && Number.isFinite(Number(p.minChildHeightCm))) {
      out.minChildHeightCm = Number(p.minChildHeightCm);
      out.heightFromPark = PARK_QUIZZES[pid]?.name || pid;
      break;
    }
  }
  return Object.keys(out).length ? out : null;
}

export async function loadParkProfileCloud({ db, fs, tripId, parkId }) {
  const local = loadParkProfileLocal(tripId, parkId);
  if (!db || !fs || !tripId || !parkId) return local;
  try {
    const snap = await fs.getDoc(fs.doc(db, "trips", tripId, "parkProfiles", parkId));
    if (snap.exists()) {
      const data = snap.data();
      if (!local || (data.updatedAt || 0) >= (local.updatedAt || 0)) {
        try { localStorage.setItem(profileLsKey(tripId, parkId), JSON.stringify(data)); } catch {}
        return data;
      }
    }
  } catch {}
  return local;
}

export function subscribeParkProfileCloud({ db, fs, tripId, parkId, onUpdate }) {
  if (!db || !fs || !fs.onSnapshot || !tripId || !parkId) return () => {};
  try {
    return fs.onSnapshot(
      fs.doc(db, "trips", tripId, "parkProfiles", parkId),
      snap => {
        if (!snap.exists()) return;
        const data = snap.data();
        try { localStorage.setItem(profileLsKey(tripId, parkId), JSON.stringify(data)); } catch {}
        onUpdate?.(data);
      },
      err => console.warn("[Voya ParkProfile] snapshot err:", err?.code || err?.message)
    );
  } catch {
    return () => {};
  }
}

export async function saveParkProfile({ db, fs, tripId, parkId, profile }) {
  if (!parkId || !profile) return;
  try {
    localStorage.setItem(profileLsKey(tripId, parkId), JSON.stringify(profile));
  } catch {}
  if (db && fs && tripId) {
    try {
      await fs.setDoc(fs.doc(db, "trips", tripId, "parkProfiles", parkId), profile, { merge: true });
    } catch (err) {
      console.warn("[Voya ParkProfile] cloud save skipped:", err?.code || err?.message);
    }
  }
}

function buildStrategyNarrative(parkId, answers, dims, affinities, hints) {
  const get = id => answers[id]?.choice;
  let openingMove = "Comece pela atração de maior afinidade nos primeiros 45 minutos do parque.";
  let pacingRule = hints.paceMode === "relaxed"
    ? "Ritmo com respiro: intercalamos atrações com pausas, fotos e áreas cobertas."
    : "Ritmo ágil: encadeamos atrações por proximidade e menor tempo real de fila.";
  let diningRule = hints.diningStyle === "table"
    ? "Pausa confortável em restaurante temático sentado fora do pico (11h30 ou 14h)."
    : "Refeições rápidas via Mobile Order antes do pico para economizar fila.";
  let nightRule = hints.nightStrategy === "show"
    ? "Reservamos janela antecipada (45 min) para o espetáculo noturno."
    : "Aproveitamos a queda de filas no fim do dia para repetir favoritas.";

  if (parkId === "mk") {
    openingMove = get("MK1") === "B"
      ? "Abertura agressiva em TRON, Seven Dwarfs ou Space Mountain antes do pico."
      : "Abertura pelos clássicos de Fantasyland/Adventureland (Peter Pan, Haunted Mansion, Pirates).";
    pacingRule = get("MK2") === "B"
      ? "Dia fluindo: teto sugerido de 55 min — trocamos filas gigantes por 2–3 atrações rápidas."
      : "Foco nos grandes sucessos: aceitamos esperas maiores pelas atrações-estrela.";
    diningRule = get("MK4") === "A"
      ? "Pausa sentada (Skipper Canteen, Liberty Tree Tavern ou Crystal Palace)."
      : "Mobile Order antecipado (Columbia Harbour House 2º andar ou Casey's Corner).";
    nightRule = get("MK6") === "A"
      ? "Posição estratégica 45 min antes do Happily Ever After (com saída fácil pela Main Street)."
      : "Contrafluxo durante os fogos: filas despencam em TRON, 7 Dwarfs e Space Mountain.";
  } else if (parkId === "epc") {
    openingMove = get("EP1") === "A"
      ? "Manhã enxuta nas 1–2 atrações chave e tarde livre dedicada ao World Showcase."
      : "Abertura focada em Cosmic Rewind, Test Track, Remy ou Frozen antes de subir a fila.";
    diningRule = get("EP3") === "A"
      ? "Rota de degustação pelos pavilhões, quiosques sazonais e Les Halles (França)."
      : "Almoço ou jantar sentado (Via Napoli, Le Cellier, Teppan Edo ou Space 220).";
    nightRule = get("EP6") === "A"
      ? "Bom ponto na beira da lagoa 30 min antes do show Luminous."
      : "Última fila estratégica em Remy, Frozen ou Cosmic Rewind antes do fechamento.";
  } else if (parkId === "hs") {
    openingMove = get("HS1") === "A"
      ? "Primeira hora em Star Wars: Galaxy's Edge (Rise of the Resistance + Millennium Falcon)."
      : "Primeira hora em Toy Story Land (Slinky Dog Dash + Toy Story Mania!) e Runaway Railway.";
    pacingRule = get("HS2") === "B"
      ? "Sunset radical fora do foco: redirecionamos energia para Runaway Railway, Pixar e Star Wars."
      : "Incluímos Tower of Terror e Rock 'n' Roller Coaster (Muppets) nas melhores janelas.";
    diningRule = get("HS4") === "A"
      ? "Encaixamos shows no ar-condicionado (Indiana Jones, musicais) como pausa do calor."
      : "Foco contínuo em filas, com Mobile Order no Docking Bay 7 ou Woody's Lunch Box.";
    nightRule = get("HS5") === "A"
      ? "Entrada no anfiteatro 45–60 min antes do Fantasmic! (ou Dining Package)."
      : "Aproveitamos o esvaziamento durante o Fantasmic! para repetir Rise ou Slinky Dog.";
  } else if (parkId === "ak") {
    openingMove = get("AK1") === "A"
      ? "Kilimanjaro Safaris bem cedo (animais mais ativos) + trilhas Gorilla Falls e Maharajah."
      : "Abertura direta em Avatar Flight of Passage (Pandora) seguida de Expedition Everest.";
    pacingRule = get("AK5") === "B"
      ? "Rota enxuta de 5–6h cumprindo os destaques para liberar descanso ou Disney Springs."
      : "Dia contemplativo com pausas no Nomad Lounge, música de rua e Pandora ao entardecer.";
    diningRule = get("AK3") === "A"
      ? "Ancoramos o meio da tarde no Festival of the Lion King ou Finding Nemo (ar-condicionado)."
      : "Almoço rápido no Satu'li Canteen (Pandora) via Mobile Order.";
    nightRule = get("AK4") === "A"
      ? "Kali River Rapids encaixada no pico do calor (13h–15h) para refrescar."
      : "Kali River Rapids rebaixada para manter roupas e tênis secos o dia inteiro.";
  } else if (parkId === "usf") {
    openingMove = get("US1") === "A"
      ? "Bloco estendido (2h+) no Beco Diagonal: Gringotts, Knockturn Alley, magia e sorvete."
      : "Passagem objetiva em Gringotts + foto no dragão e giro completo pelas áreas de cinema.";
    pacingRule = get("US2") === "B"
      ? "Sem empilhar simuladores 3D: intercalamos sempre com E.T., Múmia, MIB e shows."
      : "Sequência fluida liberada entre Transformers, Minions, Simpsons e Gringotts.";
    diningRule = get("US4") === "A"
      ? "The Bourne Stuntacular e Horror Make-Up entram como pausas premium no auge do calor."
      : "Refeição rápida no Leaky Cauldron ou Minion Cafe para manter foco nas atrações.";
    nightRule = get("US5") === "A"
      ? "Reservamos fim de tarde para Mega Movie Parade e espetáculo CineSational na lagoa."
      : "Última hora dedicada a repetir Revenge of the Mummy e Escape from Gringotts.";
  } else if (parkId === "ioa") {
    openingMove = get("IO3") === "A"
      ? "Sentido horário direto para Hogsmeade (Hagrid's e Castelo de Hogwarts) logo cedo."
      : "Sentido Marvel → Jurassic Park (Hulk, Spider-Man e VelociCoaster) com menos choque de multidão.";
    pacingRule = get("IO1") === "B"
      ? "Sem inversões extremas: priorizamos Hagrid's, Spider-Man, Jurassic e ilhas temáticas."
      : "VelociCoaster e Hulk no topo; usamos Single Rider quando a fila disparar.";
    diningRule = get("IO6") === "A"
      ? "Almoço sentado e climatizado no Mythos Restaurant ou Three Broomsticks."
      : "Balcões rápidos (Thunder Falls Terrace ou Green Eggs and Ham) fora do pico.";
    nightRule = get("IO2") === "A"
      ? "Bloco aquático (Popeye + Dudley + Jurassic River) agrupado no pico do sol."
      : "Popeye e Dudley fora das sugestões ativas para seguir 100% seco e confortável.";
  } else if (parkId === "epic") {
    const topPortal = get("EU1") === "A" ? "Super Nintendo World" : "Ministry of Magic";
    const secPortal = get("EU2") === "A" ? "Ilha de Berk" : "Dark Universe";
    openingMove = `Prioridade máxima na abertura para ${topPortal}, seguido por ${secPortal}.`;
    pacingRule = get("EU5") === "A"
      ? "Modo 5 Portais: garantimos 1–2 atrações âncora de cada mundo sem travar em um só."
      : `Modo Profundidade: concentramos mais tempo em ${topPortal} e ${secPortal} sem correria.`;
    diningRule = get("EU6") === "B"
      ? "Celestial Park como refúgio: jardins, restaurantes autorais e pausa ao entardecer."
      : "Bloqueamos janelas para os shows inéditos The Untrainable Dragon e Le Cirque Arcanus.";
    nightRule = get("EU3") === "A"
      ? "Stardust Racers destacada (especialmente iluminada ao cair da noite!)."
      : "Foco nos dark rides monumentais (Battle at the Ministry, Monsters Unchained, Mario Kart).";
  }

  return { openingMove, pacingRule, diningRule, nightRule };
}

export function buildParkProfile({ parkId, answers = {}, carryover = null, skipped = false, answeredByUid = "", answeredByName = "", minChildHeightCm = 0 }) {
  const quiz = PARK_QUIZZES[parkId];
  const baseDims = [
    "thrill", "immersion", "exploration", "pace", "entertainment",
    "dining", "interactivity", "waterTolerance", "simulatorTolerance",
  ];
  const dimAcc = {};
  baseDims.forEach(d => { dimAcc[d] = { sum: 0, count: 0 }; });

  const affinities = {};
  const relativePreferences = [];
  const tags = [];
  const boostSet = new Set();
  const deprioritizeSet = new Set();
  const hints = {
    avoidWet: false,
    avoidThrill: false,
    maxWait: 90,
    preferIndoorShows: false,
    preferInteractive: false,
    paceMode: "balanced",
    diningStyle: "quick",
    nightStrategy: "balanced",
  };

  if (carryover?.harry_potter != null) {
    affinities.harry_potter = carryover.harry_potter;
  }

  if (quiz) {
    for (const q of quiz.questions) {
      const ans = answers[q.id];
      if (!ans || (ans.choice !== "A" && ans.choice !== "B")) continue;
      const opt = q[ans.choice];
      const other = q[ans.choice === "A" ? "B" : "A"];
      if (!opt) continue;

      if (opt.tag) tags.push(opt.tag);
      relativePreferences.push({ q: q.id, preferred: opt.title, over: other?.title || "" });

      for (const [k, v] of Object.entries(opt.dims || {})) {
        if (!dimAcc[k]) dimAcc[k] = { sum: 0, count: 0 };
        dimAcc[k].sum += v;
        dimAcc[k].count += 1;
      }
      for (const [k, v] of Object.entries(opt.aff || {})) {
        affinities[k] = Math.max(affinities[k] || 0, v);
      }
      for (const kw of (opt.boost || [])) boostSet.add(kw.toLowerCase());
      for (const kw of (opt.deprioritize || [])) deprioritizeSet.add(kw.toLowerCase());
      if (opt.hints) Object.assign(hints, opt.hints);
    }
  }

  const dimensions = {};
  for (const [k, acc] of Object.entries(dimAcc)) {
    dimensions[k] = acc.count > 0
      ? { score: Math.round((acc.sum / acc.count) * 100) / 100, confidence: Math.min(0.85, Math.round((0.55 + (acc.count - 1) * 0.15) * 100) / 100) }
      : { score: 0.5, confidence: 0 };
  }

  // Se uma keyword foi promovida por outra resposta, ela vence o deprioritize
  for (const kw of boostSet) deprioritizeSet.delete(kw);

  const narrative = buildStrategyNarrative(parkId, answers, dimensions, affinities, hints);

  const cleanHeightCm = Number.isFinite(Number(minChildHeightCm)) && Number(minChildHeightCm) > 0
    ? Math.min(200, Math.round(Number(minChildHeightCm)))
    : 0;
  const finalTags = cleanHeightCm > 0
    ? [`Altura ≤ ${cleanHeightCm} cm`, ...tags].slice(0, 4)
    : tags.slice(0, 4);

  return {
    schema_version: "2.4.0",
    scope: "group_owner_only",
    answeredByUid: answeredByUid || "",
    answeredByName: answeredByName || "",
    parkId,
    parkName: quiz?.name || parkId,
    minChildHeightCm: cleanHeightCm,
    completed: !skipped && Object.keys(answers).length > 0,
    skipped: !!skipped,
    updatedAt: Date.now(),
    answers,
    dimensions,
    affinities,
    relativePreferences,
    strategy: {
      tags: finalTags,
      ...narrative,
      engineHints: {
        ...hints,
        minChildHeightCm: cleanHeightCm,
        boostKeywords: [...boostSet],
        deprioritizeKeywords: [...deprioritizeSet],
      },
    },
  };
}

let activeModalEl = null;

export function closeParkQuizModal() {
  if (activeModalEl) {
    activeModalEl.remove();
    activeModalEl = null;
  }
  document.body.classList.remove("v23-quiz-open");
}

export function openParkQuizModal({
  parkId,
  existingProfile = null,
  carryover = null,
  tripId,
  uid,
  meName = "",
  readOnly = false,
  db,
  fs,
  onComplete,
  onSkip,
}) {
  const quiz = PARK_QUIZZES[parkId];
  if (!quiz) return;
  closeParkQuizModal();

  const questions = quiz.questions;
  const answers = existingProfile?.answers ? JSON.parse(JSON.stringify(existingProfile.answers)) : {};
  let childHeightCm = Number.isFinite(Number(existingProfile?.minChildHeightCm))
    ? Number(existingProfile.minChildHeightCm)
    : (Number.isFinite(Number(carryover?.minChildHeightCm)) ? Number(carryover.minChildHeightCm) : 0);
  let kidsPicked = childHeightCm > 0;
  const heightStepIdx = questions.length;
  const totalSteps = questions.length + 1;
  let stepIdx = 0; // 0..questions.length-1 = A/B, heightStepIdx = crianças/altura, totalSteps = result
  let stepShownAt = Date.now();
  let busyAdvance = false;

  if (readOnly && !existingProfile?.completed) return;
  // Se já completou antes (ou está em modo leitura), abre direto no resumo da estratégia
  if (readOnly || existingProfile?.completed) {
    stepIdx = totalSteps;
  }

  const overlay = document.createElement("div");
  overlay.className = "v23-quiz-bd";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", `Sua Experiência Voya — ${quiz.name}`);
  document.body.appendChild(overlay);
  activeModalEl = overlay;
  document.body.classList.add("v23-quiz-open");

  function render() {
    if (!overlay.isConnected) return;
    const total = totalSteps;
    const isResult = stepIdx >= total;
    const isHeightStep = stepIdx === heightStepIdx;

    if (isResult) {
      const prof = readOnly
        ? existingProfile
        : buildParkProfile({
            parkId, answers, carryover, skipped: false,
            answeredByUid: uid, answeredByName: meName,
            minChildHeightCm: childHeightCm,
          });
      const st = prof.strategy;
      const byLbl = prof.answeredByName ? `Definida por ${prof.answeredByName} para o grupo` : "Estratégia pronta e conectada ao Concierge e às filas ao vivo";
      overlay.innerHTML = `
        <div class="v23-quiz-card result" style="--qa:${esc(quiz.accent)}">
          <div class="v23-q-top">
            <span class="v23-q-pill">${readOnly ? "✨ Estratégia do Grupo" : "✨ Experiência Voya"}</span>
            <button type="button" class="v23-q-skip" data-qclose>Fechar</button>
          </div>
          <div class="v23-res-head">
            <div class="v23-res-ico">${quiz.emoji}</div>
            <div>
              <h3>${esc(quiz.name)}</h3>
              <small>${esc(byLbl)}</small>
            </div>
          </div>
          <div class="v23-res-tags">
            ${(st.tags || []).map(t => `<span>${esc(t)}</span>`).join("")}
          </div>
          <div class="v23-res-grid">
            <div class="v23-res-item"><b>🌅 Abertura</b><p>${esc(st.openingMove)}</p></div>
            <div class="v23-res-item"><b>⚡ Ritmo & Filas</b><p>${esc(st.pacingRule)}</p></div>
            <div class="v23-res-item"><b>🍽️ Comida & Pausas</b><p>${esc(st.diningRule)}</p></div>
            <div class="v23-res-item"><b>🌙 Destaque / Noite</b><p>${esc(st.nightRule)}</p></div>
          </div>
          <div class="v23-res-acts">
            ${readOnly
              ? `<button type="button" class="v23-btn-pri" data-qclose>Entendido</button>`
              : `<button type="button" class="v23-btn-pri" id="v23ApplyBtn">🚀 Aplicar para o grupo</button>
                 <button type="button" class="v23-btn-sec" id="v23RetakeBtn">↺ Refazer (${total} toques)</button>`}
          </div>
        </div>
      `;

      overlay.querySelectorAll("[data-qclose]").forEach(b => {
        b.onclick = async () => {
          haptic(10);
          if (!readOnly) {
            await saveParkProfile({ db, fs, tripId, parkId, profile: prof });
            onComplete?.(prof);
          }
          closeParkQuizModal();
        };
      });
      if (!readOnly) {
        overlay.querySelector("#v23ApplyBtn").onclick = async () => {
          haptic(18);
          await saveParkProfile({ db, fs, tripId, parkId, profile: prof });
          closeParkQuizModal();
          onComplete?.(prof);
        };
        overlay.querySelector("#v23RetakeBtn").onclick = () => {
          haptic(12);
          stepIdx = 0;
          stepShownAt = Date.now();
          render();
        };
      }
      return;
    }

    if (isHeightStep) {
      const pct = 100;
      const presets = [
        { cm: 90, lbl: "< 97 cm" },
        { cm: 97, lbl: "97 cm" },
        { cm: 102, lbl: "102 cm" },
        { cm: 107, lbl: "107 cm" },
        { cm: 112, lbl: "112 cm" },
        { cm: 122, lbl: "122 cm" },
        { cm: 130, lbl: "130 cm" },
      ];
      overlay.innerHTML = `
        <div class="v23-quiz-card" style="--qa:${esc(quiz.accent)}">
          <div class="v23-q-top">
            <button type="button" class="v23-q-back" id="v23Back">‹ Voltar</button>
            <span class="v23-q-cnt">${total} de ${total}</span>
            <button type="button" class="v23-q-skip" id="v23Skip">Pular</button>
          </div>
          <div class="v23-q-bar"><i style="width:${pct}%"></i></div>
          ${carryover?.heightFromPark && childHeightCm > 0 ? `<div class="v23-q-carry">👶 Trouxemos a altura (${childHeightCm} cm) configurada em ${esc(carryover.heightFromPark)} — confirme ou ajuste:</div>` : ""}
          <h3 class="v23-q-prompt">Tem crianças pequenas no grupo?</h3>
          <div class="v23-q-opts">
            <button type="button" class="v23-opt ${!kidsPicked ? "sel" : ""}" id="v23KidsNo" style="--opt-bg:linear-gradient(135deg,#0f766e,#14b8a6)">
              <span class="v23-opt-em">✓</span>
              <span class="v23-opt-tx">
                <b>Não · sem restrição de altura</b>
                <small>Todos podem ir em qualquer atração do parque</small>
              </span>
              <span class="v23-opt-ck">${!kidsPicked ? "✓" : "›"}</span>
            </button>
            <button type="button" class="v23-opt ${kidsPicked ? "sel" : ""}" id="v23KidsYes" style="--opt-bg:linear-gradient(135deg,#4f46e5,#6366f1)">
              <span class="v23-opt-em">👶</span>
              <span class="v23-opt-tx">
                <b>Sim · ajustar pela menor altura</b>
                <small>Filtramos brinquedos no roteiro e no mapa automaticamente</small>
              </span>
              <span class="v23-opt-ck">${kidsPicked ? "✓" : "›"}</span>
            </button>
          </div>
          <div class="v312-qheight ${kidsPicked ? "" : "hidden"}" id="v23HeightBox">
            <div class="v312-qh-lbl">Altura da criança mais baixa:</div>
            <div class="v312-qh-chips">
              ${presets.map(pr => `<button type="button" class="v312-qhc ${childHeightCm === pr.cm ? "on" : ""}" data-qhcm="${pr.cm}">${esc(pr.lbl)}</button>`).join("")}
            </div>
            <div class="v312-qh-custom">
              <input type="number" id="v23HeightInput" min="60" max="160" inputmode="numeric" value="${childHeightCm > 0 ? childHeightCm : ""}" placeholder="Ou digite em cm (ex.: 105)">
              <button type="button" class="v23-btn-pri" id="v23HeightDone">Continuar</button>
            </div>
          </div>
          <div class="v23-q-foot">Você pode alterar a altura depois no mapa ou em Mudar planos</div>
        </div>
      `;

      overlay.querySelector("#v23Back")?.addEventListener("click", () => {
        haptic(8);
        stepIdx = Math.max(0, stepIdx - 1);
        render();
      });
      overlay.querySelector("#v23Skip")?.addEventListener("click", () => {
        haptic(8);
        stepIdx = totalSteps;
        render();
      });
      overlay.querySelector("#v23KidsNo")?.addEventListener("click", () => {
        haptic(14);
        kidsPicked = false;
        childHeightCm = 0;
        stepIdx = totalSteps;
        render();
      });
      overlay.querySelector("#v23KidsYes")?.addEventListener("click", () => {
        haptic(12);
        kidsPicked = true;
        if (!childHeightCm) childHeightCm = 107;
        render();
      });
      overlay.querySelectorAll("[data-qhcm]").forEach(btn => {
        btn.addEventListener("click", () => {
          haptic(14);
          kidsPicked = true;
          childHeightCm = Number(btn.dataset.qhcm) || 107;
          stepIdx = totalSteps;
          render();
        });
      });
      overlay.querySelector("#v23HeightDone")?.addEventListener("click", () => {
        haptic(14);
        const v = Number(overlay.querySelector("#v23HeightInput")?.value);
        if (Number.isFinite(v) && v >= 60 && v <= 160) childHeightCm = Math.round(v);
        else if (!childHeightCm) childHeightCm = 107;
        stepIdx = totalSteps;
        render();
      });
      return;
    }

    const q = questions[stepIdx];
    const picked = answers[q.id]?.choice || null;
    const pct = Math.round(((stepIdx + 1) / total) * 100);
    const showCarry = q.carryoverFrom === "harry_potter" && carryover?.fromParkName;

    overlay.innerHTML = `
      <div class="v23-quiz-card" style="--qa:${esc(quiz.accent)}">
        <div class="v23-q-top">
          ${stepIdx > 0
            ? `<button type="button" class="v23-q-back" id="v23Back">‹ Voltar</button>`
            : `<span class="v23-q-pill">${quiz.emoji} ${esc(quiz.name)}</span>`}
          <span class="v23-q-cnt">${stepIdx + 1} de ${total}</span>
          <button type="button" class="v23-q-skip" id="v23Skip">Pular</button>
        </div>

        <div class="v23-q-bar"><i style="width:${pct}%"></i></div>

        ${stepIdx === 0 ? `<div class="v23-q-greet">✨ ${esc(quiz.greeting)}</div>` : ""}
        ${showCarry ? `<div class="v23-q-carry">⚡ Já trouxemos sua afinidade de Harry Potter da ${esc(carryover.fromParkName)} — confirme o foco neste parque:</div>` : ""}

        <h3 class="v23-q-prompt">${esc(q.prompt)}</h3>

        <div class="v23-q-opts">
          ${["A", "B"].map(code => {
            const opt = q[code];
            const isSel = picked === code;
            return `<button type="button" class="v23-opt ${isSel ? "sel" : ""}" data-qchoice="${code}" style="--opt-bg:${opt.bg}">
              <span class="v23-opt-em">${opt.emoji}</span>
              <span class="v23-opt-tx">
                <b>${esc(opt.title)}</b>
                <small>${esc(opt.sub)}</small>
              </span>
              <span class="v23-opt-ck">${isSel ? "✓" : "›"}</span>
            </button>`;
          }).join("")}
        </div>

        <div class="v23-q-foot">Toque em um cartão para avançar · você pode ajustar quando quiser</div>
      </div>
    `;

    overlay.querySelector("#v23Back")?.addEventListener("click", () => {
      haptic(8);
      stepIdx = Math.max(0, stepIdx - 1);
      stepShownAt = Date.now();
      render();
    });

    overlay.querySelector("#v23Skip")?.addEventListener("click", async () => {
      haptic(10);
      const partial = buildParkProfile({ parkId, answers, carryover, skipped: true, answeredByUid: uid, answeredByName: meName, minChildHeightCm: childHeightCm });
      await saveParkProfile({ db, fs, tripId, parkId, profile: partial });
      closeParkQuizModal();
      onSkip?.(partial);
    });

    overlay.querySelectorAll("[data-qchoice]").forEach(btn => {
      btn.onclick = () => {
        if (busyAdvance) return;
        busyAdvance = true;
        haptic(14);
        const choice = btn.dataset.qchoice;
        answers[q.id] = {
          choice,
          responseTimeMs: Math.min(60000, Math.max(200, Date.now() - stepShownAt)),
          answeredAt: Date.now(),
        };
        overlay.querySelectorAll("[data-qchoice]").forEach(b => {
          const on = b === btn;
          b.classList.toggle("sel", on);
          b.classList.toggle("dim", !on);
          const ck = b.querySelector(".v23-opt-ck");
          if (ck) ck.textContent = on ? "✓" : "›";
        });
        setTimeout(() => {
          busyAdvance = false;
          stepIdx += 1;
          stepShownAt = Date.now();
          render();
        }, 230);
      };
    });
  }

  render();
}

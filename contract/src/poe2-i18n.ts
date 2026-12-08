/**
 * Справочник канонических ключей Path of Exile 2 (классы, восхождения, известные `zoneId`)
 * с локализацией RU / EN.
 *
 * Логи игры пишутся на языке клиента (RU или EN), но технический `zoneId` всегда
 * одинаковый, а классы/восхождения нормализуются в стабильный ключ. Для новых
 * локаций, которых ещё нет в словаре (например, свежие зоны 5–6 актов), функции
 * отображения аккуратно откатываются на исходную строку из `Client.txt`.
 */

export type Poe2Locale = 'ru' | 'en'

export interface Poe2LocalizedEntry {
  readonly ru: string
  readonly en: string
  readonly aliases?: readonly string[]
}

export const POE2_CLASSES = {
  // Базовые классы
  warrior: { ru: 'Воин', en: 'Warrior' },
  marauder: { ru: 'Дикарь', en: 'Marauder' },
  ranger: { ru: 'Следопыт', en: 'Ranger' },
  huntress: { ru: 'Охотница', en: 'Huntress' },
  witch: { ru: 'Ведьма', en: 'Witch' },
  sorceress: { ru: 'Чародейка', en: 'Sorceress' },
  mercenary: { ru: 'Наёмник', en: 'Mercenary', aliases: ['Наемник'] },
  duelist: { ru: 'Дуэлянт', en: 'Duelist', aliases: ['Дуэлист'] },
  monk: { ru: 'Монах', en: 'Monk' },
  shadow: { ru: 'Тень', en: 'Shadow' },
  druid: { ru: 'Друид', en: 'Druid' },
  templar: { ru: 'Жрец', en: 'Templar' },

  // Восхождения
  titan: { ru: 'Титан', en: 'Titan' },
  warbringer: { ru: 'Вестник войны', en: 'Warbringer' },
  smith_of_kitava: { ru: 'Кузнец Китавы', en: 'Smith of Kitava' },
  deadeye: { ru: 'Снайпер', en: 'Deadeye' },
  pathfinder: { ru: 'Следопыт', en: 'Pathfinder' },
  amazon: { ru: 'Амазонка', en: 'Amazon' },
  ritualist: { ru: 'Ритуалист', en: 'Ritualist' },
  infernalist: { ru: 'Инферналист', en: 'Infernalist' },
  blood_mage: { ru: 'Маг крови', en: 'Blood Mage' },
  lich: { ru: 'Лич', en: 'Lich' },
  stormweaver: { ru: 'Ткач бурь', en: 'Stormweaver' },
  chronomancer: { ru: 'Хрономант', en: 'Chronomancer' },
  witchhunter: { ru: 'Охотник на ведьм', en: 'Witchhunter' },
  gemling_legionnaire: { ru: 'Легионер-самоцветник', en: 'Gemling Legionnaire' },
  tactician: { ru: 'Тактик', en: 'Tactician' },
  invoker: { ru: 'Заклинатель стихий', en: 'Invoker' },
  acolyte_of_chayula: { ru: 'Служитель Чаюлы', en: 'Acolyte of Chayula' },
  shaman: { ru: 'Шаман', en: 'Shaman' },
  oracle: { ru: 'Оракул', en: 'Oracle' },
  slayer: { ru: 'Рубака', en: 'Slayer' },
  gladiator: { ru: 'Гладиатор', en: 'Gladiator' },
  champion: { ru: 'Чемпион', en: 'Champion' },
  assassin: { ru: 'Убийца', en: 'Assassin' },
  trickster: { ru: 'Плут', en: 'Trickster' },
  saboteur: { ru: 'Диверсант', en: 'Saboteur' },
} as const satisfies Record<string, Poe2LocalizedEntry>

export type Poe2ClassKey = keyof typeof POE2_CLASSES

export const POE2_ZONES = {
  // Города и ключевые хабы
  G1_1: { ru: 'Берег реки', en: 'The Riverbank' },
  G1_town: { ru: 'Лагерь у Клирфелла', en: 'Clearfell Encampment' },
  G2_town: { ru: 'Караван Ардуры', en: 'The Ardura Caravan' },
  G3_town: { ru: 'Лагерь зиккурата', en: 'Ziggurat Encampment' },
  G4_town: { ru: 'Кингсмарч', en: 'Kingsmarch' },
  G5_town: { ru: 'Ориата', en: 'Oriath' },
  G6_town: { ru: 'Берега Каруи', en: 'Karui Shores' },
  Endgame_Town: { ru: 'Убежище зиккурата', en: 'The Ziggurat Refuge' },

  // Убежища
  HideoutCanal: { ru: 'Убежище у канала', en: 'Canal Hideout' },
  HideoutLimestone: { ru: 'Известняковое убежище', en: 'Limestone Hideout' },
  HideoutShrine: { ru: 'Убежище святилища', en: 'Shrine Hideout' },
  HideoutDreadnought: { ru: 'Убежище дредноута', en: 'Dreadnought Hideout' },

  // Частые карты эндгейма
  MapAugury: { ru: 'Предзнаменование', en: 'Augury' },
  MapSavannah: { ru: 'Саванна', en: 'Savannah' },
  MapCrypt: { ru: 'Склеп', en: 'Crypt' },
  MapCrimsonShores: { ru: 'Багровые берега', en: 'Crimson Shores' },
  MapSandspit: { ru: 'Песчаная коса', en: 'Sandspit' },
  MapWillow: { ru: 'Ивы', en: 'Willow' },
  MapMire: { ru: 'Топь', en: 'Mire' },
  MapSteamingSprings: { ru: 'Дымящиеся источники', en: 'Steaming Springs' },
  MapBloomingField: { ru: 'Цветущее поле', en: 'Blooming Field' },
  MapRustbowl: { ru: 'Ржавая чаша', en: 'Rustbowl' },
  MapVaalFactory: { ru: 'Фабрика ваал', en: 'Vaal Factory' },
  MapSlick: { ru: 'Нефтяное пятно', en: 'Slick' },
} as const satisfies Record<string, Poe2LocalizedEntry>

export type Poe2ZoneKey = keyof typeof POE2_ZONES

function norm(value: string): string {
  return value.trim().toLowerCase().replaceAll('ё', 'е')
}

const CLASS_LOOKUP = new Map<string, Poe2ClassKey>()
for (const [key, entry] of Object.entries(POE2_CLASSES) as [Poe2ClassKey, Poe2LocalizedEntry][]) {
  CLASS_LOOKUP.set(norm(key), key)
  CLASS_LOOKUP.set(norm(entry.en), key)
  // `Следопыт` совпадает у Ranger и Pathfinder — приоритет у базового класса,
  // если ключ уже занят.
  if (!CLASS_LOOKUP.has(norm(entry.ru))) {
    CLASS_LOOKUP.set(norm(entry.ru), key)
  }
  for (const alias of entry.aliases ?? []) {
    if (!CLASS_LOOKUP.has(norm(alias))) {
      CLASS_LOOKUP.set(norm(alias), key)
    }
  }
}

const ZONE_LOOKUP = new Map<string, Poe2ZoneKey>()
for (const key of Object.keys(POE2_ZONES) as Poe2ZoneKey[]) {
  ZONE_LOOKUP.set(norm(key), key)
}

/** Приводит класс/восхождение (RU, EN или ключ) к каноническому ключу, если он известен. */
export function normalizePoe2ClassKey(raw: string | null | undefined): Poe2ClassKey | null {
  if (!raw) return null
  return CLASS_LOOKUP.get(norm(raw)) ?? null
}

/** Возвращает локализованное название класса/восхождения по ключу или исходной строке. */
export function resolvePoe2ClassLabel(
  rawOrKey: string | null | undefined,
  locale: Poe2Locale = 'ru',
): string {
  if (!rawOrKey) return ''
  const key = normalizePoe2ClassKey(rawOrKey)
  if (!key) return rawOrKey.trim()
  return POE2_CLASSES[key][locale]
}

/**
 * Возвращает название локации по каноническому `zoneId`.
 * Если `zoneId` ещё нет в словаре — отдаёт исходное имя из лога.
 */
export function resolvePoe2ZoneLabel(
  zoneId: string | null | undefined,
  fallbackName: string | null | undefined,
  locale: Poe2Locale = 'ru',
): string {
  if (zoneId) {
    const key = ZONE_LOOKUP.get(norm(zoneId))
    if (key) return POE2_ZONES[key][locale]
  }
  const fallback = fallbackName?.trim()
  if (fallback) return fallback
  if (zoneId && /^Hideout/i.test(zoneId)) {
    return locale === 'ru' ? 'Убежище' : 'Hideout'
  }
  return zoneId?.trim() ?? ''
}

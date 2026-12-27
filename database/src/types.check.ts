import type { InsertRows, SelectRow, SelectRows, TableName } from './types'

type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
type Expect<T extends true> = T

/** Only real tables are discovered: 22 tables, no enums/relations/defaults. */
export type TableNames = Expect<
  Equals<
    TableName,
    | 'cocktailBarItems'
    | 'cocktailIngredients'
    | 'cocktailRecipeItems'
    | 'cocktails'
    | 'likes'
    | 'limits'
    | 'printCovers'
    | 'printFiles'
    | 'printFolders'
    | 'prints'
    | 'recordRatings'
    | 'records'
    | 'suggestionOwnerships'
    | 'suggestionRules'
    | 'telegramNotificationChats'
    | 'userAccounts'
    | 'users'
    | 'weatherNotificationSubscriptions'
    | 'wordleDailyWords'
    | 'wordleGames'
    | 'wordleNotificationSubscriptions'
    | 'wordleWords'
  >
>

declare const record: SelectRows['records']
export const recordTitle: string = record.title
export const recordGrade: 'DISLIKE' | 'BEER' | 'LIKE' | 'RECOMMEND' | null = record.grade

declare const rating: SelectRows['recordRatings']
export const ratingGrade: 'DISLIKE' | 'BEER' | 'LIKE' | 'RECOMMEND' = rating.grade

declare const account: InsertRows['userAccounts']
export const accountPlatform: 'TWITCH' | 'KICK' | 'TELEGRAM' | 'GITHUB' = account.platform

// @ts-expect-error enums and relations are not tables
export type NotATable = SelectRow<'RecordGenre'>
// @ts-expect-error unknown table names are rejected
export type UnknownTable = SelectRow<'nope'>

import { relations } from 'drizzle-orm'
import { cocktailBarItems } from './cocktail-bar-items'
import { cocktailIngredients } from './cocktail-ingredients'
import { cocktailRecipeItems } from './cocktail-recipe-items'
import { cocktails } from './cocktails'
import { likes } from './likes'
import { printCovers } from './print-covers'
import { printFiles } from './print-files'
import { printFolders } from './print-folders'
import { prints } from './prints'
import { recordRatings } from './record-ratings'
import { records } from './records'
import { suggestionOwnerships } from './suggestion-ownerships'
import { telegramNotificationChats } from './telegram-notification-chats'
import { userAccounts } from './user-accounts'
import { users } from './users'
import { weatherNotificationSubscriptions } from './weather-notification-subscriptions'
import { wordleDailyWords } from './wordle-daily-words'
import { wordleGames } from './wordle-games'
import { wordleNotificationSubscriptions } from './wordle-notification-subscriptions'
import { wordleWords } from './wordle-words'

export const usersRelations = relations(users, ({ many, one }) => ({
  suggestionOwnerships: many(suggestionOwnerships),
  likes: many(likes),
  ratings: many(recordRatings),
  accounts: many(userAccounts),
  wordleGames: many(wordleGames),
  cocktailBarItems: many(cocktailBarItems),
  telegramNotificationChat: one(telegramNotificationChats),
  wordleNotificationSubscription: one(wordleNotificationSubscriptions),
  weatherNotificationSubscription: one(weatherNotificationSubscriptions),
}))

export const recordsRelations = relations(records, ({ many, one }) => ({
  suggestionOwnership: one(suggestionOwnerships),
  likes: many(likes),
  ratings: many(recordRatings),
}))

export const ratingsRelations = relations(recordRatings, ({ one }) => ({
  user: one(users, { fields: [recordRatings.userId], references: [users.id] }),
  record: one(records, { fields: [recordRatings.recordId], references: [records.id] }),
}))

export const likesRelations = relations(likes, ({ one }) => ({
  user: one(users, { fields: [likes.userId], references: [users.id] }),
  record: one(records, { fields: [likes.recordId], references: [records.id] }),
}))

export const suggestionOwnershipsRelations = relations(suggestionOwnerships, ({ one }) => ({
  record: one(records, { fields: [suggestionOwnerships.recordId], references: [records.id] }),
  user: one(users, { fields: [suggestionOwnerships.userId], references: [users.id] }),
}))

export const userAccountsRelations = relations(userAccounts, ({ one }) => ({
  user: one(users, { fields: [userAccounts.userId], references: [users.id] }),
}))

export const wordleGamesRelations = relations(wordleGames, ({ one }) => ({
  user: one(users, { fields: [wordleGames.userId], references: [users.id] }),
}))

export const wordleWordsRelations = relations(wordleWords, ({ many }) => ({
  dailyWords: many(wordleDailyWords),
}))

export const wordleDailyWordsRelations = relations(wordleDailyWords, ({ one }) => ({
  dictionaryWord: one(wordleWords, {
    fields: [wordleDailyWords.word],
    references: [wordleWords.word],
  }),
}))

export const cocktailsRelations = relations(cocktails, ({ many }) => ({
  items: many(cocktailRecipeItems),
}))

export const cocktailRecipeItemsRelations = relations(cocktailRecipeItems, ({ one }) => ({
  cocktail: one(cocktails, {
    fields: [cocktailRecipeItems.cocktailId],
    references: [cocktails.id],
  }),
  ingredient: one(cocktailIngredients, {
    fields: [cocktailRecipeItems.ingredientId],
    references: [cocktailIngredients.id],
  }),
}))

export const cocktailIngredientsRelations = relations(cocktailIngredients, ({ many }) => ({
  recipeItems: many(cocktailRecipeItems),
  barItems: many(cocktailBarItems),
}))

export const cocktailBarItemsRelations = relations(cocktailBarItems, ({ one }) => ({
  user: one(users, { fields: [cocktailBarItems.userId], references: [users.id] }),
  ingredient: one(cocktailIngredients, {
    fields: [cocktailBarItems.ingredientId],
    references: [cocktailIngredients.id],
  }),
}))

export const telegramNotificationChatsRelations = relations(
  telegramNotificationChats,
  ({ one }) => ({
    user: one(users, { fields: [telegramNotificationChats.userId], references: [users.id] }),
  }),
)

export const wordleNotificationSubscriptionsRelations = relations(
  wordleNotificationSubscriptions,
  ({ one }) => ({
    user: one(users, {
      fields: [wordleNotificationSubscriptions.userId],
      references: [users.id],
    }),
  }),
)

export const weatherNotificationSubscriptionsRelations = relations(
  weatherNotificationSubscriptions,
  ({ one }) => ({
    user: one(users, {
      fields: [weatherNotificationSubscriptions.userId],
      references: [users.id],
    }),
  }),
)

export const printFoldersRelations = relations(printFolders, ({ one, many }) => ({
  parent: one(printFolders, {
    fields: [printFolders.parentId],
    references: [printFolders.id],
    relationName: 'print_folder_parent',
  }),
  children: many(printFolders, { relationName: 'print_folder_parent' }),
  prints: many(prints),
}))

export const printsRelations = relations(prints, ({ one, many }) => ({
  folder: one(printFolders, {
    fields: [prints.folderId],
    references: [printFolders.id],
  }),
  covers: many(printCovers),
  files: many(printFiles),
}))

export const printCoversRelations = relations(printCovers, ({ one }) => ({
  print: one(prints, {
    fields: [printCovers.printId],
    references: [prints.id],
  }),
}))

export const printFilesRelations = relations(printFiles, ({ one }) => ({
  print: one(prints, {
    fields: [printFiles.printId],
    references: [prints.id],
  }),
}))

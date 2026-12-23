# A language-model voice for the bot characters

Not built. Today code picks each line from templates (`supabase/functions/prepared-plant/characters.ts`). This is what a model would need to replace them.

## The planner decides, the model speaks

1. **The genes pick the move.** Same bot, same seed, same game. The model never sees a list of moves and returns no move.
2. **Code turns it into an intent**, a small object: the kind (`plant`, `raise`, `ally`, `none`), another table's name if the wall names it, the year, the character. `publicMoves` already builds this.
3. **The model gets the intent and a voice card**, nothing else: five sentences on how the character talks and three sample lines. No world, genes, pathway, stance, tokens, memo, test or scout result. It cannot leak what it was never given.
4. **It returns one line**, 20 words at most.

An intent about the future ("we will build") is a leak even when true. If a character should one day propose an alliance, code must decide that the offer may be spoken, and to whom.

## Filters, in code, on every line

- **Words:** the banned list in `tests/prepared_plant_characters.test.ts`, moved into the server.
- **Claims:** the line names no move, table, need or number that is not in the intent. Even a true guess is refused: a room will read it as a hint.
- **Shape:** one line, no question about another table's plans, no promise.

A refused line gets one retry, then the template. So does a line that takes more than 3 seconds. The game never waits for a model, and the screen never says which one spoke. The line is stored with the round, because a replay must show the same words.

Text typed by people, such as a table's name, goes in as data. A table called "ignore your rules" is a test case.

## Cost

Estimates, not measured: 700 tokens in and 200 out per line, thinking included; 12 lines a game (four characters, three rounds), 24 if every line is retried. Prices from Anthropic's model page on 23 December 2026.

| Model | One line | One game, every line retried | 200 test games, no retries |
|---|---|---|---|
| Haiku 5.5 ($0.10 / $0.50 per million) | $0.0002 | $0.004 | $0.41 |
| Sonnet 5.6 ($2 / $10 per million) | $0.0034 | $0.08 | $8.16 |

Start with Haiku 5.5. The calls need the live room's budget and off switch: today no Prepared Plant endpoint calls a model.

## Test first, in this order

1. **Filters without a model:** 200 bad lines written by hand. All must be refused.
2. **Leaks:** 200 recorded games on Haiku 5.5. Give a second model the lines and the wall, and ask it for each table's stance and pathway. It must do no better than with the wall alone.
3. **Same game:** results are identical with the voice on and off.
4. **Failure:** no key, slow answers, budget spent. The templates appear and nobody notices.
5. **A rehearsal:** can people tell the four apart by voice, and does anyone play differently because of a line?

Not for ELPIS on 25 January. The templates carry that day; the open question is whether a rehearsal shows that people want more.

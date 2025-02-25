import { Container, interfaces } from "inversify";
import { TYPES } from "./symbols.ts";
import { CookieService } from "./services/cookieService.ts";
import { PageService } from "./services/pageService.ts";
import { Database } from "./services/db.ts";
import { Runtime } from "./Runtime.ts";
import { App } from "./App.ts";
import { OptionsRepository } from "./services/optionsRepository.ts";
import { ChecksService } from "./services/checksService.ts";
import { LanguageService } from "./services/LanguageService.ts";
import { GeneratorsService } from "./services/GeneratorsService.ts";
import { UserService } from "./services/userService.ts";
import { NotificationService } from "./services/notificationService.ts";
import { AIService } from "./services/aiService.ts";

const myContainer = new Container();
myContainer.bind<Database>(TYPES.Database).to(Database).inSingletonScope();
myContainer
  .bind<CookieService>(TYPES.CookieService)
  .to(CookieService)
  .inSingletonScope();
myContainer
  .bind<PageService>(TYPES.PageService)
  .to(PageService)
  .inSingletonScope();
myContainer.bind<Runtime>(TYPES.Runtime).to(Runtime).inSingletonScope();
myContainer.bind<App>(TYPES.App).to(App).inTransientScope();
myContainer
  .bind<interfaces.Factory<App>>(TYPES["Factory<App>"])
  .toFactory<App>((context: interfaces.Context) => {
    return () => {
      return context.container.get<App>(TYPES.App);
    };
  });
myContainer
  .bind<OptionsRepository>(TYPES.OptionsRepository)
  .to(OptionsRepository)
  .inSingletonScope();
myContainer
  .bind<ChecksService>(TYPES.ChecksService)
  .to(ChecksService)
  .inSingletonScope();
myContainer
  .bind<LanguageService>(TYPES.LanguageService)
  .to(LanguageService)
  .inSingletonScope();
myContainer
  .bind<GeneratorsService>(TYPES.GeneratorsService)
  .to(GeneratorsService)
  .inSingletonScope();
myContainer
  .bind<UserService>(TYPES.UserService)
  .to(UserService)
  .inSingletonScope();
myContainer
  .bind<NotificationService>(TYPES.NotificationService)
  .to(NotificationService)
  .inSingletonScope();
myContainer
  .bind<AIService>(TYPES.AIService)
  .to(AIService)
  .inSingletonScope();

export { myContainer };

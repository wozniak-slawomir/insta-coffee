import { Container, interfaces } from "inversify";
import { TYPES } from "./src/symbols.ts";
import { CookieService } from "./src/services/cookieService.ts";
import { PageService } from "./src/services/pageService.ts";
import { Database } from "./src/services/db.ts";
import { Runtime } from "./src/Runtime.ts";
import { App } from "./src/App.ts";
import { OptionsRepository } from "./src/services/optionsRepository.ts";
import { ChecksService } from "./src/services/checksService.ts";
import { LanguageService } from "./src/services/LanguageService.ts";
import { GeneratorsService } from "./src/services/GeneratorsService.ts";
import { UserService } from "./src/services/userService.ts";

const myContainer = new Container();
myContainer
  .bind<CookieService>(TYPES.CookieService)
  .to(CookieService)
  .inSingletonScope();
myContainer
  .bind<PageService>(TYPES.PageService)
  .to(PageService)
  .inSingletonScope();
myContainer.bind<Database>(TYPES.Database).to(Database).inSingletonScope();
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

export { myContainer };

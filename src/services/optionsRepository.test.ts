import { assertEquals } from "@std/assert";
import { OptionsRepository } from "./optionsRepository.ts";
import * as AppTypes from "../types.ts";
import { setEnvForTests } from "../utils.ts";

await setEnvForTests();

Deno.test(
  "OptionsRepository getOptions should return the current options",
  () => {
    const initialOptions = {
      username: "testuser",
      password: "testpass",
      // ...other options...
    } as unknown as AppTypes.InstaCoffeeOptions;
    const repository = new OptionsRepository(initialOptions);
    const result = repository.getOptions();

    assertEquals(result.username, "testuser");
    assertEquals(result.password, "testpass");
  },
);

Deno.test(
  "OptionsRepository setOptions should update the current options",
  () => {
    const initialOptions = {
      username: "oldUser",
      password: "oldPass",
      // ...other options...
    } as unknown as AppTypes.InstaCoffeeOptions;
    const repository = new OptionsRepository(initialOptions);
    const newOptions = {
      username: "newUser",
      password: "newPass",
      // ...other options...
    } as unknown as AppTypes.InstaCoffeeOptions;
    repository.setOptions(newOptions);

    const result = repository.getOptions();
    assertEquals(result.username, "newUser");
    assertEquals(result.password, "newPass");
  },
);

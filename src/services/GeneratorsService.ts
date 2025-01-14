import { inject, injectable } from "inversify";
import { PageService } from "./pageService.ts";
import { TYPES } from "../symbols.ts";
import { logger } from "../utils.ts";
import { INSTAGRAM_URL } from "../const.ts";
import { PageJson, SubProp } from "../types.ts";

@injectable()
export class GeneratorsService {
  @inject(TYPES.PageService)
  private pageService: PageService;

  graphqlQueryUsers() {
    const pageService = this.pageService;

    return async function* ({
      queryHash,
      getResponseProp,
      graphqlVariables: graphqlVariablesIn,
    }: {
      queryHash: string;
      getResponseProp: (json: any) => any;
      graphqlVariables: {
        id?: string;
        after?: string;
        shortcode?: string;
        include_reel?: boolean;
      };
    }) {
      const graphqlUrl =
        `${INSTAGRAM_URL}/graphql/query/?query_hash=${queryHash}`;

      const graphqlVariables = {
        first: Deno.env.get("FOLLOWERS_BATCH_AMOUNT") ?? 20,
        ...graphqlVariablesIn,
      };

      let hasNextPage: boolean = true;
      let i: number = 0;

      while (hasNextPage) {
        const url = `${graphqlUrl}&variables=${
          JSON.stringify(
            graphqlVariables,
          )
        }`;
        // logger.log(url);
        await pageService.page.goto(url);
        const json: PageJson = await pageService.getPageJson();

        const subProp: SubProp = getResponseProp(json);
        const pageInfo = subProp.page_info;
        const { edges } = subProp;

        const ret: string[] = [];
        edges.forEach((e) => ret.push(e.node.username));

        graphqlVariables.after = pageInfo.end_cursor;
        hasNextPage = pageInfo.has_next_page;
        i += 1;

        if (hasNextPage as boolean) {
          logger.log(`Has more pages (current ${i})`);
          // await sleep(300);
        }
        yield ret;
      }
      return;
    };
  }

  getFollowersOrFollowingGenerator({
    userId,
    getFollowers = false,
  }: {
    userId: string;
    getFollowers?: boolean;
  }) {
    return this.graphqlQueryUsers()({
      getResponseProp: (json) =>
        json.data.user[getFollowers ? "edge_followed_by" : "edge_follow"],
      graphqlVariables: { id: userId },
      queryHash: getFollowers
        ? "37479f2b8209594dde7facb0d904896a"
        : "58712303d941c6855d4e888c5f0cd22f",
    });
  }
}

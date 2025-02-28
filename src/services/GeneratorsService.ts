import { inject, injectable } from "inversify";
import { PageService } from "./pageService.ts";
import { TYPES } from "../symbols.ts";
import { logger } from "../utils.ts";
import {
  FOLLOWERS_BATCH_AMOUNT,
  GET_FOLLOWERS_QUERY_HASH,
  GET_FOLLOWING_QUERY_HASH,
  INSTAGRAM_URL,
  USERS_WHO_LIKED_CONTENT_QUERY_HASH,
} from "../const/const.ts";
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
      getResponseProp: (json: PageJson) => SubProp;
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
        first: FOLLOWERS_BATCH_AMOUNT,
        ...graphqlVariablesIn,
      };

      let hasNextPage = true;
      let i = 0;

      while (hasNextPage) {
        const url = `${graphqlUrl}&variables=${
          JSON.stringify(
            graphqlVariables,
          )
        }`;
        // logger.log(url);
        await pageService.page.goto(url);
        const json = await pageService.getPageJson();

        const subProp = getResponseProp(json);
        const pageInfo = subProp.page_info;
        const { edges } = subProp;

        const ret: string[] = [];
        edges.forEach((e) => ret.push(e.node.username));

        graphqlVariables.after = pageInfo.end_cursor;
        hasNextPage = pageInfo.has_next_page;
        i += 1;

        if (hasNextPage) {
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
      getResponseProp: (json) => {
        const subProp = getFollowers
          ? json.data.user.edge_followed_by
          : json.data.user.edge_follow;
        if (!subProp) {
          throw new Error("SubProp is undefined");
        }
        return subProp;
      },
      graphqlVariables: { id: userId },
      queryHash: getFollowers
        ? GET_FOLLOWERS_QUERY_HASH
        : GET_FOLLOWING_QUERY_HASH,
    });
  }
  getUsersWhoLikedContentGenerator({ contentId }: { contentId: string }) {
    return this.graphqlQueryUsers()({
      getResponseProp: (json) =>
        json.data.shortcode_media.edge_liked_by.edges.map((edge) =>
          edge.node.username
        ),
      graphqlVariables: {
        shortcode: contentId,
        include_reel: true,
      },
      queryHash: USERS_WHO_LIKED_CONTENT_QUERY_HASH,
    });
  }
}

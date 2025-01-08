import { inject, injectable } from "inversify";
import { GeneratorsService } from "./GeneratorsService.ts";
import { TYPES } from "../symbols.ts";

@injectable()
export class UserService {
  @inject(TYPES.GeneratorsService) private generatorsService: GeneratorsService;

  async getFollowersOrFollowing({
    userId,
    getFollowers = false,
  }: {
    userId: string;
    getFollowers: boolean;
  }) {
    let users = [];
    for await (const usersBatch of this.generatorsService.getFollowersOrFollowingGenerator(
      {
        userId,
        getFollowers,
      }
    )) {
      users = [...users, ...usersBatch];
    }
    return users;
  }

  getUsersWhoLikedContent({ contentId }: { contentId: string }) {
    return this.generatorsService.graphqlQueryUsers()({
      getResponseProp: (json) => json.data.shortcode_media.edge_liked_by,
      graphqlVariables: {
        shortcode: contentId,
        include_reel: true,
      },
      queryHash: "d5d763b1e2acf209d62d22d184488e57",
    });
  }
}

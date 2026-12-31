import postJson from "tiny-post-json";

export class UpstreamGraphQLError extends Error {
  status: string[];

  constructor(message: string, status: string | string[] = []) {
    super(message);
    this.status = Array.isArray(status) ? status : [status];
  }
}

type GraphQLResponse<T> = {
  data?: T;
  errors?: { message: string; status?: string | string[] }[];
};

export async function runQuery<R>({
  headers,
  query,
  url,
  variables,
}: {
  headers?: Record<string, string>;
  query: string;
  url: string;
  variables?: Record<string, unknown>;
}): Promise<R> {
  const response = (await postJson(
    url,
    {
      query: query.replace(/\s+/g, " "),
      ...(variables ? { variables } : {}),
    },
    headers ? { headers } : undefined,
  ).catch(function (error) {
    throw new UpstreamGraphQLError(error.message);
  })) as GraphQLResponse<R>;
  if (!response) {
    throw new UpstreamGraphQLError("No response from GraphQL endpoint");
  }
  if (response.errors) {
    const statuses = response.errors.flatMap((error) =>
      error.status === undefined ? [] : [error.status],
    );
    const status = statuses.flat();
    throw new UpstreamGraphQLError(
      response.errors.map((e) => e.message).join("; "),
      status,
    );
  }
  return response.data!;
}

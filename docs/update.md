# Get template updates

How to bring later changes from the template into an application you made from it.

Your application has its own repository, and nothing changes in it until you merge an update. **Use this template** copies the files without their history, so link the two once. Without the link, Git reports a conflict in almost every file that has changed since.

## Link the application once

You can do this at any time, even after you have changed the application. Start from an up-to-date `main` with nothing uncommitted.

1. Add the template as a second remote and find the commit your application was made from. The last command looks for the template commit with the same files as your first commit.

   ```sh
   git remote add template https://github.com/Janimeister/janimeister-stack.git
   git fetch template
   first=$(git rev-list --max-parents=0 HEAD)
   git log template/main --format='%H %T %cs %s' | grep "$(git rev-parse "$first^{tree}")"
   ```

2. Copy the first value on the line it prints, and use it here in place of the placeholder:

   ```sh
   git merge -s ours --allow-unrelated-histories -m "Link to the template" '<template commit>'
   ```

3. [Check the issue numbers](#check-the-issue-numbers), then run `git push`.

This changes no files. It only records where your application started. If `main` accepts only pull requests, do it on a branch and [merge that without squashing](#merge-the-pull-request).

If the search prints nothing, choose the last template commit from before you created the application. When unsure, choose an older one. Too old only means more conflicts, but Git treats everything up to the commit you choose as already in your application, so with one that is too new you miss changes.

In a new clone, add the remote again. The link itself is in the history.

## Merge an update

1. Start a branch and merge without committing:

   ```sh
   git switch -c template-update
   git fetch template
   git merge --no-commit template/main
   ```

2. Resolve the conflicts. `git status` lists them.
   - **Files you deleted**, such as `docs/collaboration.md`: delete them again with `git rm`.
   - **`package-lock.json`:** resolve `package.json` first. Then run `git checkout --theirs package-lock.json` and `npm install`.
3. [Check the migrations](#check-the-migrations), even if Git reports no conflict in them.
4. Run `npm ci`, `npm run setup` and the [checks](develop.md#development-checks), and commit.
5. [Check the issue numbers](#check-the-issue-numbers). Then push and open a pull request.

### Check the migrations

Both repositories number their migrations from the same point, so two different files can have the same number. Git can also combine the two lists without a conflict and leave them wrong. See whether the update brings any:

```sh
git diff --stat HEAD...MERGE_HEAD -- migrations
```

If it prints nothing, carry on. If your application has never had a migration of its own, keep the template's. Otherwise keep only yours, and generate a new one for what the template changed:

1. Resolve `worker/db/schema.ts` so that it has both your tables and the template's changes.
2. Read the template's new SQL files with `git diff HEAD...MERGE_HEAD -- 'migrations/*.sql'`. Note any statements that change data, because the generator only sees the schema.
3. Put your own migrations back and generate the new one:

   ```sh
   git rm -rfq migrations
   git checkout HEAD -- migrations
   npm run db:generate
   ```

4. Review the new SQL and add the statements you noted. Never edit or rename a migration that has already been released.

### Check the issue numbers

Many of the template's commit messages contain text such as `Closes #107`, meaning an issue in the template. When those commits reach your `main`, GitHub reads them as your own issue numbers and [can close those issues](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue). List the numbers after you have committed the merge and before you push it:

```sh
git fetch origin
git log origin/main..HEAD --format=%B | grep -oiE '(close[sd]?|fix(e[sd])?|resolve[sd]?):? +#[0-9]+' | sort -u
```

If any of them is an open issue in your application, write it down and reopen it once the commits are on `main`. A new application has no issues, so there is nothing to reopen.

### Merge the pull request

Choose **Create a merge commit**. Squashing or rebasing drops the link to the template commits, and the next update repeats conflicts you have already resolved. If the option is missing, turn on **Allow merge commits** in the repository's settings.

Then [release](deploy.md) to staging before production, as with any other change.

## Keep conflicts small

- Put your features in new files under `src/` and `worker/`. In files that came from the template, such as `src/main.tsx` and `worker/index.ts`, add only the lines that connect them.
- Update often. Several small updates are easier than one large one.
- If a fix would help every application, make it in the template first and merge it from there.

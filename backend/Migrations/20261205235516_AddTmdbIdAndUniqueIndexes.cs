using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace backend.Migrations
{
    /// <inheritdoc />
    public partial class AddTmdbIdAndUniqueIndexes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_UserMediaItems_UserId",
                table: "UserMediaItems");

            migrationBuilder.AlterColumn<string>(
                name: "Username",
                table: "Users",
                type: "TEXT",
                nullable: false,
                collation: "NOCASE",
                oldClrType: typeof(string),
                oldType: "TEXT");

            migrationBuilder.AlterColumn<string>(
                name: "Email",
                table: "Users",
                type: "TEXT",
                nullable: false,
                collation: "NOCASE",
                oldClrType: typeof(string),
                oldType: "TEXT");

            migrationBuilder.AddColumn<int>(
                name: "TmdbId",
                table: "MediaItems",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.Sql(@"
                UPDATE ""Users"" SET ""Email"" = trim(""Email""), ""Username"" = trim(""Username"");

                UPDATE ""Users""
                SET ""Email"" = CASE
                    WHEN instr(""Email"", '@') > 1
                        THEN substr(""Email"", 1, instr(""Email"", '@') - 1) || '+dup' || ""Id"" || substr(""Email"", instr(""Email"", '@'))
                    ELSE ""Email"" || '_dup' || ""Id""
                END
                WHERE ""Id"" NOT IN (
                    SELECT MIN(""Id"") FROM ""Users"" GROUP BY lower(""Email"")
                );

                UPDATE ""Users""
                SET ""Username"" = ""Username"" || '_' || ""Id""
                WHERE ""Id"" NOT IN (
                    SELECT MIN(""Id"") FROM ""Users"" GROUP BY lower(""Username"")
                );

                DELETE FROM ""UserMediaItems""
                WHERE ""Id"" NOT IN (
                    SELECT MAX(""Id"") FROM ""UserMediaItems"" GROUP BY ""UserId"", ""MediaItemId""
                );
            ");

            migrationBuilder.CreateIndex(
                name: "IX_Users_Email",
                table: "Users",
                column: "Email",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Users_Username",
                table: "Users",
                column: "Username",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_UserMediaItems_UserId_MediaItemId",
                table: "UserMediaItems",
                columns: new[] { "UserId", "MediaItemId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_MediaItems_TmdbId_MediaType",
                table: "MediaItems",
                columns: new[] { "TmdbId", "MediaType" },
                unique: true,
                filter: "\"TmdbId\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Users_Email",
                table: "Users");

            migrationBuilder.DropIndex(
                name: "IX_Users_Username",
                table: "Users");

            migrationBuilder.DropIndex(
                name: "IX_UserMediaItems_UserId_MediaItemId",
                table: "UserMediaItems");

            migrationBuilder.DropIndex(
                name: "IX_MediaItems_TmdbId_MediaType",
                table: "MediaItems");

            migrationBuilder.DropColumn(
                name: "TmdbId",
                table: "MediaItems");

            migrationBuilder.AlterColumn<string>(
                name: "Username",
                table: "Users",
                type: "TEXT",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "TEXT",
                oldCollation: "NOCASE");

            migrationBuilder.AlterColumn<string>(
                name: "Email",
                table: "Users",
                type: "TEXT",
                nullable: false,
                oldClrType: typeof(string),
                oldType: "TEXT",
                oldCollation: "NOCASE");

            migrationBuilder.CreateIndex(
                name: "IX_UserMediaItems_UserId",
                table: "UserMediaItems",
                column: "UserId");
        }
    }
}

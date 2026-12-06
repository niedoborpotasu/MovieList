namespace backend.Data;

using Microsoft.EntityFrameworkCore;
using backend.Models;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) {}

    public DbSet<MediaItem> MediaItems { get; set; }
    public DbSet<Actor> Actors { get; set; }
    public DbSet<Director> Directors { get; set; }
    public DbSet<User> Users { get; set; }
    public DbSet<UserMediaItem> UserMediaItems { get; set; }
    public DbSet<Season> Seasons { get; set; }
    public DbSet<Episode> Episodes { get; set; }
    public DbSet<UserSeason> UserSeasons { get; set; }
    public DbSet<UserEpisode> UserEpisodes { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>(entity =>
        {
            entity.Property(u => u.Email).UseCollation("NOCASE");
            entity.Property(u => u.Username).UseCollation("NOCASE");

            entity.HasIndex(u => u.Email).IsUnique();
            entity.HasIndex(u => u.Username).IsUnique();
        });

        modelBuilder.Entity<MediaItem>(entity =>
        {
            entity.HasIndex(m => new { m.TmdbId, m.MediaType })
                .IsUnique()
                .HasFilter("\"TmdbId\" IS NOT NULL");
        });

        modelBuilder.Entity<UserMediaItem>(entity =>
        {
            entity.HasIndex(u => new { u.UserId, u.MediaItemId })
                .IsUnique();
        });
    }
}

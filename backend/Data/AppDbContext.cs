using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<MediaItem> MediaItems { get; set; }
    public DbSet<User> Users { get; set; }
    public DbSet<UserMediaItem> UserMediaItems { get; set; }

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

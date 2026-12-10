using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<MediaItem> MediaItems { get; set; }
    public DbSet<User> Users { get; set; }
    public DbSet<UserMediaItem> UserMediaItems { get; set; }
    public DbSet<Friendship> Friendships { get; set; }
    public DbSet<UserEpisodeRating> UserEpisodeRatings { get; set; }
    public DbSet<UserSeasonRating> UserSeasonRatings { get; set; }

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>(entity =>
        {
            entity.Property(u => u.Email).UseCollation("NOCASE");
            entity.Property(u => u.Username).UseCollation("NOCASE");
            entity.Property(u => u.RankingVisibility)
                .HasDefaultValue(RankingVisibility.FriendsOnly)
                .HasSentinel((RankingVisibility)(-1));
            entity.Property(u => u.FriendsListVisibility)
                .HasDefaultValue(FriendsListVisibility.FriendsOnly)
                .HasSentinel((FriendsListVisibility)(-1));
            entity.Property(u => u.IsDiscoverable)
                .HasDefaultValue(true)
                .ValueGeneratedNever();
            entity.Property(u => u.IsActive)
                .HasDefaultValue(true)
                .ValueGeneratedNever();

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

        modelBuilder.Entity<Friendship>(entity =>
        {
            entity.HasOne(f => f.Requester)
                .WithMany()
                .HasForeignKey(f => f.RequesterId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasOne(f => f.Addressee)
                .WithMany()
                .HasForeignKey(f => f.AddresseeId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(f => new { f.RequesterId, f.AddresseeId })
                .IsUnique();
        });

        modelBuilder.Entity<UserEpisodeRating>(entity =>
        {
            entity.HasOne(e => e.User)
                .WithMany()
                .HasForeignKey(e => e.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(e => new { e.UserId, e.SeriesTmdbId, e.SeasonNumber, e.EpisodeNumber })
                .IsUnique();
        });

        modelBuilder.Entity<UserSeasonRating>(entity =>
        {
            entity.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);

            entity.HasIndex(s => new { s.UserId, s.SeriesTmdbId, s.SeasonNumber })
                .IsUnique();
        });
    }
}

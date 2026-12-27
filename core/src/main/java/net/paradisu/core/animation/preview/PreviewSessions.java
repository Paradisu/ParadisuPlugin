/*
 * The official plugin for the Paradisu server. Copyright (C) 2026 Paradisu. https://paradisu.net
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

package net.paradisu.core.animation.preview;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.InstantSource;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * Pairing codes and the sessions they open. A player gets a short, single-use code in game and types it into
 * Blockbench, which then holds a long secret token. Everything is kept in memory. Thread safe.
 */
public final class PreviewSessions {
    private static final Duration CODE_LIFETIME = Duration.ofSeconds(60);
    private static final Duration SESSION_LIFETIME = Duration.ofHours(12);
    /** No 0/O or 1/I, which are easy to confuse when typing. */
    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    private static final int CODE_LENGTH = 8;

    /**
     * @param token the secret which resumes the session
     * @param id a public name for the session, used for its resource pack namespace and ids
     */
    public record Session(String token, String id, UUID player, long expires) {}

    private record Code(UUID player, long expires) {}

    private final SecureRandom random = new SecureRandom();
    private final Map<String, Code> codes = new HashMap<>();
    private final Map<String, Session> sessions = new HashMap<>();
    private final InstantSource clock;
    private final int maxSessions;

    public PreviewSessions(InstantSource clock, int maxSessions) {
        this.clock = clock;
        this.maxSessions = maxSessions;
    }

    /** A new code for a player, which replaces any earlier one. */
    public synchronized String createCode(UUID player) {
        prune();
        this.codes.values().removeIf(code -> code.player().equals(player));
        StringBuilder code = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) {
            code.append(ALPHABET.charAt(this.random.nextInt(ALPHABET.length())));
        }
        this.codes.put(code.toString(), new Code(player, now() + CODE_LIFETIME.toMillis()));
        return code.toString();
    }

    /**
     * Uses up a code. A player has one session, so this ends their previous one.
     *
     * @return the new session, or empty if the code is wrong, used or expired, or no session is free
     */
    public synchronized Optional<Session> redeem(String input) {
        prune();
        Code code = this.codes.remove(input.trim().toUpperCase(Locale.ROOT));
        if (code == null) {
            return Optional.empty();
        }
        this.sessions.values().removeIf(session -> session.player().equals(code.player()));
        if (this.sessions.size() >= this.maxSessions) {
            return Optional.empty();
        }
        Session session = new Session(hex(32), hex(6), code.player(), now() + SESSION_LIFETIME.toMillis());
        this.sessions.put(session.token(), session);
        return Optional.of(session);
    }

    public synchronized Optional<Session> resume(String token) {
        prune();
        return Optional.ofNullable(this.sessions.get(token));
    }

    /**
     * Ends the sessions of players matching a condition.
     *
     * @return the ended sessions
     */
    public synchronized List<Session> revoke(Predicate<UUID> players) {
        List<Session> revoked = new ArrayList<>(this.sessions.values().stream()
                .filter(session -> players.test(session.player()))
                .toList());
        revoked.forEach(session -> this.sessions.remove(session.token()));
        this.codes.values().removeIf(code -> players.test(code.player()));
        return revoked;
    }

    /** The players with a session. */
    public synchronized List<UUID> players() {
        prune();
        return this.sessions.values().stream().map(Session::player).toList();
    }

    private void prune() {
        long now = now();
        this.codes.values().removeIf(code -> code.expires() <= now);
        this.sessions.values().removeIf(session -> session.expires() <= now);
    }

    private long now() {
        return this.clock.millis();
    }

    private String hex(int bytes) {
        byte[] value = new byte[bytes];
        this.random.nextBytes(value);
        return HexFormat.of().formatHex(value);
    }
}

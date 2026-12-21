package io.mope2020.server;

/** An admin-API error with an HTTP status (port of SandboxError / SettingsError). */
public final class SandboxError extends RuntimeException {
    public final int status;
    public SandboxError(int status, String message) { super(message); this.status = status; }
}

package io.mope2020.master;

public final class RegistryError extends RuntimeException {
    public final int status; public final String code;
    public RegistryError(int status, String code) { super(code); this.status = status; this.code = code; }
}

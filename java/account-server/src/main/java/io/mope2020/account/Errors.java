package io.mope2020.account;

public final class Errors {
    private Errors() {}
    public static class Api extends RuntimeException { public final int status; public final String code; public Api(int status, String code, String msg) { super(msg == null ? code : msg); this.status = status; this.code = code; } }
    public static final class Account extends Api { public Account(int s, String c) { super(s, c, null); } public Account(int s, String c, String m) { super(s, c, m); } }
    public static final class Shop extends Api { public Shop(int s, String c) { super(s, c, null); } }
}
